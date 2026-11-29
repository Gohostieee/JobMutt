# Install and update JobMutt on Omarchy

The private [Releases page](https://github.com/Gohostieee/JobMutt/releases) serves a signed native x86_64 Linux executable. Its two entry points share one installation. `JobMutt` opens the desktop workspace; `jobmutt` runs the CLI without starting a webview. These are **not** AppImage, DEB, RPM, macOS, Windows or ARM builds. The Linux desktop libraries must be installed even on a CLI-only machine.

## Install once

On a current Omarchy system, check the prerequisites, including the signature verifier. Provision any missing packages through your normal trusted package manager; do not run the installer as root.

```bash
pacman -Q github-cli gtk3 minisign python webkit2gtk-4.1
gh release view --repo github.com/Gohostieee/JobMutt --json tagName
```

The second command should print a release tag. Use your own authenticated GitHub CLI, with access to this private repository. **Contents: read on JobMutt only** is sufficient; a release download does not require a write token. The scheduled check needs that authentication outside an interactive shell (for example, an existing `gh` keyring login). A temporary shell-only `GH_TOKEN` won't automatically be available to the timer. JobMutt never asks for or stores a token; it delegates downloads to `gh`.

Run this once as your regular user, not root. It fetches the reviewed bootstrap program by Git blob ID, verifies its digest, then verifies the latest binary with the release public key **before** executing it. It also enables an hourly systemd user timer. For manual updates instead, add `--no-timer` after `install`.

```bash
(
  set -euo pipefail
  installer=$(mktemp)
  trap 'rm -f "$installer"' EXIT
  gh api --hostname github.com repos/Gohostieee/JobMutt/git/blobs/700e871a91f50bc225c0b36a2671ed49155d7f29 --jq .content | base64 -d > "$installer"
  echo "d201b64a341a2db80d8b287c4317bf1377ad1a4cf59c692655e73693a8b35554  $installer" | sha256sum -c -
  python3 -I "$installer" install
)
```

```bash
~/.local/share/jobmutt-release/JobMutt             # desktop
~/.local/share/jobmutt-release/jobmutt jobs list  # CLI, even with the desktop closed
```

To prefer the release CLI in your shell, add `export PATH="$HOME/.local/share/jobmutt-release:$PATH"` to your shell profile. No existing program in `~/.local/bin` is overwritten. A binary previously copied by `npm run cli:install`, an older desktop install, and a source checkout **do not bootstrap or update themselves**. The release uses the usual JobMutt workspace; quit an older desktop instance normally before opening the new desktop on that workspace. Desktop-only document/worker operations still need the desktop.

## How updates behave

After login and then hourly, the timer runs the pinned Python installer **without launching JobMutt**. It compares stable versions, obtains the versioned `latest.json` and exact Linux asset from the fixed private repository, verifies Tauri's Minisign signature **and the signed file name and version**, and reads the executable's release metadata without running it. Only then does it rename the new executable into place on the same filesystem. Both launchers pick it up on their next invocation. It never restarts a process, opens an app/data store to check for updates, or interrupts an edit, import or export. While an older desktop still owns a workspace, CLI commands may still use that desktop's existing IPC bridge.

```bash
~/.local/share/jobmutt-release/jobmutt --version
~/.local/share/jobmutt-release/jobmutt --check-update
~/.local/share/jobmutt-release/jobmutt --update
systemctl --user list-timers jobmutt-update.timer
journalctl --user -u jobmutt-update.service -n 20
```

With no newer version, nothing is replaced. Download, authentication, staging and signature errors leave the installed executable in place. Fix connectivity or `gh` authentication, then retry. Don't bypass a signature error. Checks deliberately don't launch the candidate to probe local libraries: keep the Omarchy runtime packages current, and update those first if a new build cannot start. Disable scheduled checks with `systemctl --user disable --now jobmutt-update.timer`; manual checks still work. Re-enable with `systemctl --user enable --now jobmutt-update.timer`.

To recover a damaged installation, disable the timer, move **only** `~/.local/share/jobmutt-release` aside, then run the pinned bootstrap again. No automatic downgrade is allowed. Do not delete `com.jobmutt.app`, profiles, resumes, Codex settings or any other application data. If the timer can't be enabled on this session, the installer reports an error after installing the verified program; run it again from your user session, or use manual updates.

## Maintainers

Publishing uses an [opt-in, local maintainer service](linux-publishing.md). No GitHub Actions plan or runner is involved. Clients use only the read-only installer and timer above.

The release uses the [Tauri v2 signature format](https://v2.tauri.app/plugin/updater/), including an authenticated version comment. The [stock updater plugin](https://docs.rs/tauri-plugin-updater/2.14.1/tauri_plugin_updater/) needs a running Tauri application handle and a supported bundle installer. It can't update a separately copied CLI while the desktop is closed. Both entry points instead share a user-owned executable; the custom manifest target `linux-x86_64-native` does not advertise an AppImage. The [Tauri GitHub pipeline](https://v2.tauri.app/distribute/pipelines/github/) and [tauri-action](https://github.com/tauri-apps/tauri-action/tree/action-v1.0.0) are not used.
