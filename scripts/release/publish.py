"""Publish a complete signed build from the checked-out commit, never replace an asset or tag."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

from update import ASSET, PLATFORM, REPO, gh, manifest_entry, run, verify, version


def api(path, *args):
    return json.loads(run("gh", "api", "--hostname", "github.com", f"repos/{REPO}/{path}", *args))


def digest(path):
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def publish(directory, number, bootstrap=False):
    version(number)
    sha = run("git", "rev-parse", "HEAD").decode().strip()
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise ValueError("Expected the checked-out commit")
    run("git", "diff", "--exit-code", "--quiet", "HEAD", "--")
    tag = f"v{number}"
    if not bootstrap and api("git/ref/heads/main")["object"]["sha"] != sha:
        print("Superseded by a new main commit; nothing to publish.")
        return
    if bootstrap and number != "0.2.0":
        raise ValueError("Only the initial 0.2.0 release can bootstrap outside main")
    binary = directory / ASSET
    sig = binary.with_suffix(".sig")
    signature = sig.read_text().strip()
    verify(binary, signature, number)
    if set(re.findall(rb"jobmutt-release-source:([0-9a-f]{40})", binary.read_bytes())) != {sha.encode()}:
        raise ValueError("Signed build does not identify this source commit")
    releases = json.loads(run("gh", "api", "--hostname", "github.com", "--paginate", "--slurp",
                              f"repos/{REPO}/releases?per_page=100"))
    releases = [r for page in releases for r in page]
    release = next((r for r in releases if r["tag_name"] == tag), None)
    if any(not r["draft"] and not r["prerelease"] and version(r["tag_name"].removeprefix("v")) > version(number)
           for r in releases):
        print("A newer version is published; nothing to do.")
        return
    refs = [r for r in api(f"git/matching-refs/tags/{tag}") if r["ref"] == f"refs/tags/{tag}"]
    if refs and (not release or refs[0]["object"]["sha"] != sha):
        raise ValueError(f"Refusing to reuse existing tag {tag}")
    if release and release["target_commitish"] != sha:
        raise ValueError(f"Release {tag} has a different commit; refusing to change it")
    if bootstrap and any(r["tag_name"] != tag for r in releases):
        raise ValueError("Bootstrap requires an empty release channel")
    if release and not release["draft"]:
        if not refs:
            raise ValueError("Published release tag missing")
        print(f"{tag} already published from {sha}; nothing changed.")
        return
    if not release:
        notes = (f"Signed desktop and standalone CLI for x86_64 Omarchy Linux. "
                 f"[Install, update or recover](https://github.com/{REPO}/blob/{sha}/docs/linux-releases.md).\n\n"
                 f"Source: `{sha}`. Existing development installs are not replaced.")
        gh("create", tag, "--draft", "--target", sha, "--title", f"JobMutt {number}", "--notes", notes)
    info = json.loads(gh("view", tag, "--json", "databaseId,isDraft,targetCommitish,assets"))
    if not info["isDraft"] or info["targetCommitish"] != sha:
        raise ValueError("Expected a draft for the checked-out commit")
    assets = {a["name"]: a for a in info["assets"]}
    expected = {ASSET, sig.name, "latest.json"}
    if assets.keys() - expected:
        raise ValueError("Unexpected draft assets; refusing to publish")
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        if ASSET in assets and assets[ASSET]["digest"] != digest(binary):
            raise ValueError("Draft contains different build bytes; refusing to replace them")
        if sig.name in assets:
            gh("download", tag, "--pattern", sig.name, "--dir", stage)
            signature = (stage / sig.name).read_text().strip()
            verify(binary, signature, number)
        manifest = {"version": number, "platforms": {PLATFORM: {
            "url": f"https://github.com/{REPO}/releases/download/{tag}/{ASSET}", "signature": signature}}}
        latest = directory / "latest.json"
        latest.write_text(json.dumps(manifest, indent=2) + "\n")
        for path in (binary, sig, latest):
            if path.name not in assets:
                gh("upload", tag, path, timeout=300)
        downloaded = stage / "verified"
        gh("download", tag, "--pattern", "*", "--dir", downloaded, timeout=300)
        if {p.name for p in downloaded.iterdir()} != expected:
            raise ValueError("Incomplete draft; not publishing")
        remote_number, remote_sig = manifest_entry(json.loads((downloaded / latest.name).read_bytes()), tag)
        if (remote_sig != (downloaded / sig.name).read_text().strip()
                or digest(downloaded / ASSET) != digest(binary)):
            raise ValueError("Downloaded draft assets differ")
        verify(downloaded / ASSET, remote_sig, remote_number)
    if not refs:
        api("git/refs", "--method", "POST", "-f", f"ref=refs/tags/{tag}", "-f", f"sha={sha}")
    if api(f"git/ref/tags/{tag}")["object"]["sha"] != sha:
        raise ValueError("Release tag does not point at the verified source")
    api(f"releases/{info['databaseId']}", "--method", "PATCH", "-F", "draft=false", "-f", "make_latest=legacy")
    print(f"https://github.com/{REPO}/releases/tag/{tag}")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path)
    p.add_argument("version")
    p.add_argument("--bootstrap", action="store_true")
    args = p.parse_args()
    try:
        publish(args.directory, args.version, args.bootstrap)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as e:
        p.exit(1, f"Publish stopped: {e}\n")
