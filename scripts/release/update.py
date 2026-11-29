"""Install/check/update the per-user Omarchy release. Python 3 stdlib only."""
import argparse
import base64
import fcntl
import hashlib
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = "Gohostieee/JobMutt"
ASSET = "JobMutt-linux-x86_64"
PLATFORM = "linux-x86_64-native"
PUBLIC_KEY = "RWQx9T81YvR4dgSWh6tqO404vmFDnxlq4N52OSTbuI/W99CF9uzvOLZ5"
SERVICE = """[Unit]
Description=Check for a signed JobMutt release

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I %h/.local/share/jobmutt-release/update.py update
Environment=PATH=%h/.local/bin:%h/.local/share/mise/shims:/usr/local/bin:/usr/bin:/bin
"""
TIMER = """[Unit]
Description=Update JobMutt for the next launch

[Timer]
OnStartupSec=2min
OnCalendar=hourly
Persistent=true
RandomizedDelaySec=5min

[Install]
WantedBy=timers.target
"""


def version(text):
    if not isinstance(text, str) or not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", text):
        raise ValueError("Expected a stable numeric release version")
    return tuple(map(int, text.split(".")))


def run(*args, timeout=60):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, timeout=timeout).stdout


def gh(*args, timeout=60):
    return run("gh", "release", *args, "--repo", f"github.com/{REPO}", timeout=timeout)


def manifest_entry(manifest, tag):
    number = manifest["version"]
    version(number)
    entry = manifest["platforms"][PLATFORM]
    if tag != f"v{number}" or entry["url"] != f"https://github.com/{REPO}/releases/download/{tag}/{ASSET}":
        raise ValueError("Release tag, version and platform URL must agree")
    return number, entry["signature"]


def verify(binary, signature, number):
    sig = binary.with_suffix(".minisig")
    sig.write_bytes(base64.b64decode(signature.strip(), validate=True))
    comment = run("minisign", "-V", "-Q", "-P", PUBLIC_KEY, "-m", binary, "-x", sig).decode().rstrip("\n")
    if ([s for s in comment.split("\t") if s.startswith("version:")] != [f"version:{number}"]
            or [s for s in comment.split("\t") if s.startswith("file:")] != [f"file:{ASSET}"]):
        raise ValueError("The signed file name or version doesn't match this release")


def installed_version(binary):
    with binary.open("rb") as f:
        f.seek(max(0, binary.stat().st_size - 256))
        match = re.search(rb"\x00jobmutt-release-v1:([0-9.]+):[0-9a-f]{40}\n\Z", f.read())
        if match:
            text = match.group(1).decode()
            version(text)
            return text
        f.seek(0)
        if hashlib.file_digest(f, "sha256").hexdigest() == "a7334234df33ef77dd003782abb4199493ec9a4d3abbad4d233a010141fffab5":
            return "0.2.0"
    raise ValueError("Unknown release metadata; move the damaged install aside and bootstrap again")


def enable_timer():
    units = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "systemd/user"
    units.mkdir(parents=True, exist_ok=True)
    for suffix, contents in (("service", SERVICE), ("timer", TIMER)):
        path = units / f"jobmutt-update.{suffix}"
        try:
            with path.open("x") as f:
                f.write(contents)
        except FileExistsError:
            if not path.is_symlink() and suffix == "service" and path.read_text() == SERVICE.replace(
                    "/usr/bin/python3 -I %h/.local/share/jobmutt-release/update.py update", "%h/.local/share/jobmutt-release/JobMutt --update"):
                with tempfile.NamedTemporaryFile(dir=units, mode="w", delete=False) as f:
                    f.write(contents)
                os.replace(f.name, path)
            elif path.is_symlink() or path.read_text() != contents:
                raise ValueError(f"Not replacing existing {path}")
    run("systemctl", "--user", "daemon-reload")
    run("systemctl", "--user", "enable", "--now", "jobmutt-update.timer")


def update(mode, no_timer):
    if sys.platform != "linux" or platform.machine() != "x86_64":
        raise ValueError("Only native x86_64 Linux releases are supported")
    root = Path.home() / ".local/share/jobmutt-release"
    binary, cli = root / "JobMutt", root / "jobmutt"
    if mode == "install":
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (not root.is_dir() or root.is_symlink() or root.stat().st_uid != os.getuid()
            or root.stat().st_mode & 0o022):
        raise ValueError(f"Install into a private, user-owned {root} first")
    with (root / ".update.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        marker = root / ".managed-v1"
        if not marker.exists():
            if mode != "install" or set(root.iterdir()) != {root / ".update.lock"}:
                raise ValueError(f"Not a managed JobMutt installation: {root}")
            marker.touch(exist_ok=False)
        if binary.is_symlink() or (os.path.lexists(cli) and (not cli.is_symlink() or cli.readlink() != Path("JobMutt"))):
            raise ValueError(f"Not replacing an unrelated file in {root}")
        current = installed_version(binary) if binary.exists() else None
        if current is None and mode != "install":
            raise ValueError("No release installed; run the bootstrap installer")
        tag = gh("view", "--json", "tagName", "--jq", ".tagName").decode().strip()
        version(tag.removeprefix("v"))
        with tempfile.TemporaryDirectory(dir=root, prefix=".staging-") as tmp:
            stage = Path(tmp)
            gh("download", tag, "--pattern", "latest.json", "--dir", stage)
            number, signature = manifest_entry(json.loads((stage / "latest.json").read_bytes()), tag)
            if current is not None and version(current) >= version(number):
                print(f"Installed {current}; no newer release.")
            elif mode == "check":
                print(f"{number} is available (installed: {current}).")
            else:
                gh("download", tag, "--pattern", ASSET, "--dir", stage, timeout=300)
                pending = stage / ASSET
                verify(pending, signature, number)
                pending.chmod(0o755)
                if installed_version(pending) != number:
                    raise ValueError("Signed executable reports an unexpected version")
                os.replace(pending, binary)
                print(f"Installed JobMutt {number}; running processes were left alone.")
        if mode == "install":
            if not cli.is_symlink():
                cli.symlink_to(binary.name)
            manager = root / "update.py"
            source = Path(__file__).read_bytes()
            if manager.is_symlink() or manager.exists() and manager.read_bytes() != source:
                raise ValueError(f"Not replacing an unrecognized installer: move {manager} aside first")
            if not manager.exists():
                with manager.open("xb") as f:
                    f.write(source)
            if not no_timer:
                enable_timer()
            print(f"Desktop: {binary}\nCLI: {cli}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["install", "check", "update"])
    parser.add_argument("--no-timer", action="store_true", help="do not enable the user timer on install")
    args = parser.parse_args()
    try:
        update(args.mode, args.no_timer)
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        sys.exit(f"JobMutt release operation failed: {exc}")
