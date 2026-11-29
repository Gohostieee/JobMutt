# Publish from the maintainer's Omarchy machine

**Only for the release owner.** The [client installer](linux-releases.md) never installs these programs. Clients need neither signing keys nor repository write access. There are no GitHub Actions, self-hosted runners, webhooks or external mirrors in this system.

## Install the trusted publisher

Review the publisher code at a specific commit before installing it. From that reviewed checkout, as your normal user:

```bash
/usr/bin/python3 -I scripts/release/maintainer.py install
PUBLISHER="$HOME/.local/share/jobmutt-publisher/maintainer.py"
/usr/bin/python3 -I "$PUBLISHER" status
```

Install copies the reviewed publisher outside the checkout and writes the two user unit files. **It does not enable a timer or publish anything.** If upgrading the trusted publisher itself, disable its timer, wait for an active publish to finish, move its program directory and its two unit files aside, and reinstall from the newly reviewed commit. Installed publisher code never updates itself from main.

On Omarchy the builder needs Python 3.11+, Git, GitHub CLI, Bubblewrap with unprivileged user/network namespaces, Minisign, Xvfb (`xorg-server-xvfb`), D-Bus, a C/C++ linker, `pkgconf`, `jq`, GTK 3, WebKitGTK 4.1, Rust/Cargo and Node/npm. The publisher checks for Rust 1.99.1 and Node 26.13.1 with its bundled npm. Select these versions for the service rather than changing your global defaults. Provision these through your normal trusted package/toolchain manager. The publisher never installs host dependencies or runs as root. Missing tools or isolation stop publication; there is no host-build fallback. Allow disk space for a full temporary test and release build. No host dependency cache is shared with candidate code.

The owner needs a noninteractive `gh` login authorized to read the private repository and write tags and releases (repository **Contents: write**), and the original owner-controlled Tauri key at `~/.tauri/jobmutt-release/updater.key`, owned by this user and mode 0600. Back it up securely; never add it to Git, a client, or a GitHub secret for this publisher. The bootstrap key is stored in Tauri's base64-wrapped Minisign format with an empty passphrase; an encrypted key requiring an interactive prompt is not supported by the timer. The isolated builder gets neither the key nor the login.

If this account also installed the original v0.2.0 client timer, rerun the **current** [hash-pinned client bootstrap](linux-releases.md#install-once) before publishing. It replaces only the known legacy unit with one that runs the independent Python verifier, never the downloaded app. The publisher rejects the legacy unit. As with any local signing file, programs you deliberately run under the same Unix account have that account's access; use a dedicated maintainer account if the key also needs isolation from your day-to-day software.

## Publish now or schedule checks

After the release changes have been reviewed and landed on **main**:

```bash
PUBLISHER="$HOME/.local/share/jobmutt-publisher/maintainer.py"
/usr/bin/python3 -I "$PUBLISHER" publish   # one check; no duplicate if this commit is already live
/usr/bin/python3 -I "$PUBLISHER" enable    # explicitly opt into hourly, persistent checks
/usr/bin/python3 -I "$PUBLISHER" status
journalctl --user -u jobmutt-publish.service -n 50
/usr/bin/python3 -I "$PUBLISHER" disable   # disable scheduling; manual publish still works
```

The timer catches up at login/wake when the user manager runs. The machine need not stay on. If it misses several commits, it builds the current main tip, not every intermediate commit. When offline or after a failed build, the previous published release stays usable; the next check retries. Disabling the timer doesn't kill a build already in progress.

## Release boundary

1. The trusted publisher checks the private repository's main SHA and latest release, then fetches **only main** into a fresh bare Git repository. It accepts no user-selected ref, URL or candidate binary. The version is `0.2.<first-parent commit count>`; normal main advances increase it without a manual bump. After the initial `0.2.0` bootstrap it refuses to publish diverged history over an existing automatically published release.
2. A Bubblewrap namespace hydrates registry-pinned Cargo/npm dependencies from lockfiles. It sees no checkout, host home, session sockets or credentials. npm lifecycle scripts are disabled; Cargo only fetches. A networkless namespace then checks out the exact SHA, installs offline, runs the frontend/native/signature tests and builds the program. The publisher freezes that executable outside the writable build directory and mounts it read-only in another networkless namespace for the standalone CLI and actual desktop PDF workflow. Upstream scripts and candidate binaries have no host processes, signing key, Git credentials or desktop session. Only system tools/libraries and specific toolchain files are mounted read-only. The build and its private caches are discarded afterwards.
3. After the sandbox exits, the publisher accepts only a bounded regular executable containing the selected source SHA. It rechecks main and signs the bytes and the filename/version comment with the existing key. It never executes the candidate on the host. The signing key is decoded into an anonymous memory file for Minisign, not copied into a workspace.
4. It stages the binary, detached signature and version-specific `latest.json` in a draft. It downloads the complete draft, compares the binary digest, verifies the signature and rechecks main before creating the tag and publishing. It doesn't clobber assets or move tags. A failed upload retains the exact signed bytes under `~/.local/state/jobmutt-publisher/pending-<sha>` for retry; repeating a successful publish is a no-op. A conflicting existing draft/tag is an error, not permission to overwrite it. Inspect such a draft; a subsequent main commit gets a distinct version. A local lock prevents overlapping maintainer runs.

The first release, [v0.2.0](https://github.com/Gohostieee/JobMutt/releases/tag/v0.2.0), was manually verified and published from its exact tagged source before this maintainer-side scheduler was added. Its tag, binary, signature and manifest remain unchanged.
