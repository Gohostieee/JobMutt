"""Build as an unprivileged user, with a private filesystem, PID/IPC namespace and display."""
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import tomllib
from pathlib import Path

from update import ASSET, run


def tools():
    if run("rustc", "--version").decode().split()[1] != "1.99.1" or run("node", "--version").strip() != b"v26.13.1":
        raise ValueError("Select the reviewed Rust 1.99.1 and Node 26.13.1 toolchains for publishing")
    rust = Path(run("rustc", "--print", "sysroot").decode().strip()).resolve()
    if rust.parent != (Path.home() / ".rustup/toolchains").resolve() and rust != Path("/usr"):
        raise ValueError("Expected a distro or rustup toolchain; refusing to mount an arbitrary directory")
    node = Path(run("node", "-p", "process.execPath").decode().strip()).resolve()
    npm = node.parent.parent / "lib/node_modules/npm"
    if not (npm / "bin/npm-cli.js").is_file():
        raise ValueError("Install a Node distribution with npm")
    mounts = {str(rust): "/opt/rust", str(node): "/opt/bin/node", str(npm): "/opt/npm"}
    for name in ("minisign", "Xvfb"):
        path = shutil.which(name)
        if not path:
            raise ValueError(f"Missing maintainer prerequisite: {name}")
        mounts[str(Path(path).resolve())] = "/opt/bin/" + name
    return mounts


def sandbox(work, mounts, command, network=False, inputs=None):
    args = ["/usr/bin/bwrap", "--unshare-all", "--unshare-user", "--unshare-pid", "--unshare-ipc",
            "--unshare-net", "--die-with-parent", "--new-session", "--cap-drop", "ALL", "--clearenv",
            "--ro-bind", "/usr", "/usr", "--tmpfs", "/usr/local",
            "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib", "/lib64",
            "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--tmpfs", "/run",
            "--dir", "/home/build", "--dir", "/opt/bin", "--bind", str(work), "/work", "--chdir", "/work"]
    if network:
        args.remove("--unshare-net")
        args += ["--share-net", "--ro-bind", "/etc/resolv.conf", "/etc/resolv.conf"]
    for path in ("/etc/fonts", "/etc/ld.so.cache", "/etc/ssl/certs", "/etc/ca-certificates/extracted"):
        if Path(path).exists():
            args += ["--ro-bind", path, path]
    for host, guest in {**mounts, **(inputs or {})}.items():
        args += ["--ro-bind", str(host), guest]
    args += ["--symlink", "/opt/npm/bin/npm-cli.js", "/opt/bin/npm"]
    for k, v in {"PATH": "/opt/bin:/opt/rust/bin:/usr/bin", "HOME": "/home/build",
                 "CARGO_HOME": "/work/cargo", "CARGO_TARGET_DIR": "/work/target",
                 "CARGO_NET_OFFLINE": "false" if network else "true", "CARGO_BUILD_JOBS": "2",
                 "CARGO_INCREMENTAL": "0", "CARGO_PROFILE_TEST_DEBUG": "0",
                 "CARGO_PROFILE_RELEASE_LTO": "thin", "CARGO_PROFILE_RELEASE_CODEGEN_UNITS": "8",
                 "npm_config_cache": "/work/npm-cache", "LANG": "C.UTF-8", "PYTHONDONTWRITEBYTECODE": "1",
                 "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}.items():
        args += ["--setenv", k, v]
    with tempfile.TemporaryDirectory() as cfg:
        for name, text in (("passwd", f"build:x:{os.getuid()}:{os.getgid()}:Build:/home/build:/bin/sh\n"),
                           ("group", f"build:x:{os.getgid()}:\n"), ("machine-id", os.urandom(16).hex() + "\n")):
            f = Path(cfg) / name
            f.write_text(text)
            args += ["--ro-bind", str(f), f"/etc/{name}"]
        with tempfile.TemporaryFile(dir=work.parent) as log:
            try:
                subprocess.run([*args, "--", *command], check=True, env={}, stdin=subprocess.DEVNULL,
                               stdout=log, stderr=subprocess.STDOUT, close_fds=True, timeout=5400)
            finally:
                log.seek(max(0, os.fstat(log.fileno()).st_size - 6000))
                text = log.read(6000).decode(errors="replace")
                print("".join(c for c in text if c.isprintable() or c == "\n"), flush=True)


def build(bare, sha, number, output):
    mounts = tools()
    source = lambda path: run("git", "--git-dir", bare, "show", f"{sha}:{path}")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        work = Path(tmp)
        fetch = work / "fetch"
        fetch.mkdir()
        lock = json.loads(source("package-lock.json"))
        for name, pkg in lock["packages"].items():
            if not name or pkg.get("inBundle") and "resolved" not in pkg:
                continue
            if not re.fullmatch(r"https://registry\.npmjs\.org/[A-Za-z0-9@._/+-]+\.tgz", pkg.get("resolved", "")) or not pkg.get("integrity", "").startswith("sha512-"):
                raise ValueError("Offline hydration supports integrity-pinned public npm packages only")
        root = lock["packages"][""]
        package = {k: root[k] for k in ("name", "version", "dependencies", "devDependencies")}
        for spec in [*package["dependencies"].values(), *package["devDependencies"].values()]:
            if not re.fullmatch(r"[~^]?[0-9]+(?:\.[0-9]+){0,2}", spec):
                raise ValueError("Unsupported root dependency specifier")
        (fetch / "package.json").write_text(json.dumps(package))
        (fetch / "package-lock.json").write_text(json.dumps(lock))
        cargo_lock = source("src-tauri/Cargo.lock")
        for pkg in tomllib.loads(cargo_lock.decode())["package"]:
            if pkg.get("source") not in (None, "registry+https://github.com/rust-lang/crates.io-index"):
                raise ValueError("Offline hydration supports locked crates.io dependencies only")
        (fetch / "Cargo.lock").write_bytes(cargo_lock)
        manifest = source("src-tauri/Cargo.toml")
        toml = tomllib.loads(manifest.decode())
        if any(table in toml for table in ("workspace", "patch", "replace")):
            raise ValueError("Non-registry Cargo workspaces need a reviewed fetch recipe")
        for target in (toml, *toml.get("target", {}).values()):
            for table in ("dependencies", "dev-dependencies", "build-dependencies"):
                for dep in target.get(table, {}).values():
                    if isinstance(dep, dict) and dep.keys() - {"version", "features", "default-features", "package", "optional"}:
                        raise ValueError("Non-registry Cargo dependencies need a reviewed fetch recipe")
        (fetch / "Cargo.toml").write_bytes(manifest)
        (fetch / "src").mkdir()
        (fetch / "src/main.rs").touch()
        (fetch / "src/lib.rs").touch()
        sandbox(work, mounts, ["/bin/sh", "-ec", "cd fetch; npm ci --ignore-scripts --no-audit --no-fund; cargo fetch --locked --target x86_64-unknown-linux-gnu"], network=True)
        out = work / "out"
        out.mkdir()
        recipe = Path(__file__).resolve().parent
        sandbox(work, mounts, ["/bin/bash", "/recipe/test-build.sh", sha, number],
                inputs={bare: "/origin.git", recipe / "test-build.sh": "/recipe/test-build.sh",
                        recipe / "build.sh": "/recipe/build.sh"})
        parent = os.open(out, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
        try:
            fd = os.open(ASSET, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=parent)
        finally:
            os.close(parent)
        with os.fdopen(fd, "rb") as binary:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or not 0 < info.st_size < 256 * 1024 * 1024:
                raise ValueError("Expected one regular Linux executable under 256 MiB")
            data = binary.read()
        if not data.startswith(b"\x7fELF") or set(re.findall(rb"jobmutt-release-source:([0-9a-f]{40})", data)) != {sha.encode()}:
            raise ValueError("Candidate does not identify the fetched main commit")
        frozen = output / ASSET
        frozen.write_bytes(data)
        frozen.chmod(0o500)
        sandbox(work, mounts, ["/bin/bash", "/recipe/smoke.sh", sha, number],
                inputs={frozen: "/release/JobMutt", recipe / "smoke.sh": "/recipe/smoke.sh"})
