#!/usr/bin/python3 -I
"""Maintainer-only publisher. Never install this on a release client."""
import argparse
import base64
import fcntl
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from publish import api, publish
from sandbox import build
from update import ASSET, REPO, gh, run, verify, version

REMOTE = f"https://github.com/{REPO}.git"
FILES = ("maintainer.py", "publish.py", "sandbox.py", "build.sh", "test-build.sh", "smoke.sh", "update.py")
SERVICE = """[Unit]
Description=Test and publish signed JobMutt updates from main

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I %h/.local/share/jobmutt-publisher/maintainer.py publish
Environment=PATH=%h/.local/bin:%h/.cargo/bin:%h/.local/share/mise/shims:/usr/local/bin:/usr/bin:/bin
UMask=0077
Nice=10
CPUWeight=20
IOWeight=20
TasksMax=256
MemoryHigh=5G
MemoryMax=8G
TimeoutStartSec=3h
"""
TIMER = """[Unit]
Description=Check JobMutt main for a new release

[Timer]
OnStartupSec=5min
OnCalendar=hourly
Persistent=true
RandomizedDelaySec=5min

[Install]
WantedBy=timers.target
"""


def sign(directory, number):
    key = Path.home() / ".tauri/jobmutt-release/updater.key"
    fd = os.open(key, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source, os.fdopen(os.memfd_create("jobmutt-signing-key"), "wb") as decoded:
        st = os.fstat(source.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid() or st.st_mode & 0o077:
            raise ValueError("Release key must be a private file owned by this user")
        decoded.write(base64.b64decode(source.read().strip(), validate=True))
        decoded.flush()
        decoded.seek(0)
        message = directory / ASSET
        detached = message.with_suffix(".minisig")
        subprocess.run(["minisign", "-S", "-W", "-s", f"/proc/self/fd/{decoded.fileno()}", "-m", message,
                        "-x", detached, "-t", f"timestamp:{int(time.time())}\tfile:{ASSET}\tversion:{number}"],
                       input=b"\n", check=True, pass_fds=(decoded.fileno(),))
    signature = base64.b64encode(detached.read_bytes()).decode()
    message.with_suffix(".sig").write_text(signature + "\n")
    verify(message, signature, number)


def main_head():
    return api("git/ref/heads/main")["object"]["sha"]


def release_main():
    check_client_unit()
    state = Path.home() / ".local/state/jobmutt-publisher"
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (state / "lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("A publisher is already running.")
            return
        sha = main_head()
        if not re.fullmatch("[0-9a-f]{40}", sha):
            raise ValueError("Invalid GitHub commit")
        latest = json.loads(gh("view", "--json", "targetCommitish,tagName"))
        if latest["targetCommitish"] == sha:
            print(f"{latest['tagName']} already publishes this main commit.")
            return
        with tempfile.TemporaryDirectory(dir=state) as tmp:
            bare = Path(tmp) / "main.git"
            run("git", "init", "--quiet", "--bare", "--initial-branch=main", bare)
            run("git", "--git-dir", bare, "-c", "credential.https://github.com.helper=!gh auth git-credential",
                "fetch", "--quiet", "--no-tags", "--no-recurse-submodules", REMOTE, "refs/heads/main:refs/heads/main", timeout=300)
            if run("git", "--git-dir", bare, "rev-parse", "refs/heads/main").decode().strip() != sha:
                print("Main advanced while fetching; retry on the next check.")
                return
            run("git", "--git-dir", bare, "cat-file", "-e", f"{sha}:scripts/release/maintainer.py")
            if latest["tagName"] != "v0.2.0":
                run("git", "--git-dir", bare, "merge-base", "--is-ancestor", latest["targetCommitish"], sha)
            depth = int(run("git", "--git-dir", bare, "rev-list", "--first-parent", "--count", sha))
            number = f"0.2.{depth}"
            if version(number) <= version(latest["tagName"].removeprefix("v")):
                raise ValueError("Main no longer advances the release series; not reusing a version")
            pending = state / f"pending-{sha}"
            if not pending.exists():
                output = Path(tmp) / "signed"
                output.mkdir(mode=0o700)
                build(bare, sha, number, output)
                if main_head() != sha:
                    print("Main advanced during testing; nothing signed or published.")
                    return
                sign(output, number)
                output.rename(pending)
            publish(pending, number, sha)
            shutil.rmtree(pending)


def install():
    dest = Path.home() / ".local/share/jobmutt-publisher"
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    units = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "systemd/user"
    units.mkdir(parents=True, exist_ok=True)
    files = {dest / name: Path(__file__).resolve().with_name(name).read_bytes() for name in FILES}
    files.update({units / "jobmutt-publish.service": SERVICE.encode(), units / "jobmutt-publish.timer": TIMER.encode()})
    for path, content in files.items():
        if path.is_symlink() or path.exists() and path.read_bytes() != content:
            raise ValueError(f"Refusing to replace {path}; disable publishing and move the existing copy aside first")
    for path, content in files.items():
        if not path.exists():
            with path.open("xb") as f:
                f.write(content)
    run("systemctl", "--user", "daemon-reload")
    print("Installed maintainer tools; scheduling has NOT been enabled.")


def check_client_unit():
    unit = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "systemd/user/jobmutt-update.service"
    if unit.exists() and "/JobMutt --update" in unit.read_text():
        raise ValueError("Migrate the legacy executable-based client timer with the reviewed bootstrap before publishing here")


def timer(command):
    name = "jobmutt-publish.timer"
    if command == "status":
        subprocess.run(["systemctl", "--user", "list-timers", "--all", name], check=True)
        return
    if command == "enable":
        check_client_unit()
        from sandbox import tools
        tools()
        key = (Path.home() / ".tauri/jobmutt-release/updater.key").lstat()
        if not stat.S_ISREG(key.st_mode) or key.st_uid != os.getuid() or key.st_mode & 0o077:
            raise ValueError("Set up the private owner-controlled signing key first")
        run("/usr/bin/bwrap", "--unshare-all", "--ro-bind", "/usr", "/usr", "--symlink",
            "usr/lib", "/lib64", "--symlink", "usr/lib", "/lib", "/usr/bin/true")
    subprocess.run(["systemctl", "--user", command, "--now", name], check=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("command", choices=("install", "publish", "enable", "disable", "status"))
    args = p.parse_args()
    os.umask(0o077)
    try:
        if os.getuid() == 0:
            raise ValueError("Run as the unprivileged maintainer, not root")
        if args.command == "install":
            install()
        elif args.command == "publish":
            os.chdir("/")
            release_main()
        else:
            timer(args.command)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as e:
        p.exit(1, f"JobMutt publisher stopped: {e}\n")
