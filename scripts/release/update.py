"""Install/check/update the per-user Omarchy release. Python 3 stdlib only."""
import argparse
import base64
import fcntl
import hashlib
import http.client
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

REPO = "Gohostieee/JobMutt"
CHANNEL = f"https://github.com/{REPO}/releases"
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


class GitHubRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        dest = urllib.parse.urlsplit(newurl)
        if dest.scheme != "https" or dest.netloc not in {
                "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}:
            raise ValueError("Unexpected release redirect; nothing installed")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def download(url, path, limit):
    request = urllib.request.Request(url, headers={"User-Agent": "JobMutt-release"})
    with urllib.request.build_opener(GitHubRedirect()).open(request, timeout=60) as response, path.open("xb") as dst:
        size = 0
        while chunk := response.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                raise ValueError("Release download exceeded its size limit")
            dst.write(chunk)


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
        with tempfile.TemporaryDirectory(dir=root, prefix=".staging-") as tmp:
            stage = Path(tmp)
            download(f"{CHANNEL}/latest/download/latest.json", stage / "latest.json", 128 * 1024)
            manifest = json.loads((stage / "latest.json").read_bytes())
            tag = f"v{manifest['version']}"
            number, signature = manifest_entry(manifest, tag)
            if current is not None and version(current) >= version(number):
                print(f"Installed {current}; no newer release.")
            elif mode == "check":
                print(f"{number} is available (installed: {current}).")
            else:
                pending = stage / ASSET
                download(f"{CHANNEL}/download/{tag}/{ASSET}", pending, 256 * 1024 * 1024)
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
            if manager.is_symlink():
                raise ValueError(f"Not replacing an unrecognized installer: move {manager} aside first")
            previous = manager.read_bytes() if manager.exists() else None
            if previous != source:
                if previous is not None and hashlib.sha256(previous).hexdigest() != "d201b64a341a2db80d8b287c4317bf1377ad1a4cf59c692655e73693a8b35554":
                    raise ValueError(f"Not replacing an unrecognized installer: move {manager} aside first")
                with tempfile.NamedTemporaryFile(dir=root, delete=False) as f:
                    f.write(source)
                os.replace(f.name, manager)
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
    except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException, subprocess.SubprocessError) as exc:
        sys.exit(f"JobMutt release operation failed: {exc}")
