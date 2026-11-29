# Install and update JobMutt on Omarchy

The private [Releases page](https://github.com/Gohostieee/JobMutt/releases) serves a signed native x86_64 Linux executable. Its two entry points share one installation. `JobMutt` opens the desktop workspace; `jobmutt` runs the CLI without starting a webview. These are **not** AppImage, DEB, RPM, macOS, Windows or ARM builds. The Linux desktop libraries must be installed even on a CLI-only machine.

## Install once

On a current Omarchy system, install the prerequisites, including the signature verifier:

```bash
sudo pacman -S --needed github-cli gtk3 minisign python webkit2gtk-4.1
gh release view --repo github.com/Gohostieee/JobMutt --json tagName
```

The second command should print a release tag. Use your own authenticated GitHub CLI, with access to this private repository. **Contents: read on JobMutt only** is sufficient; a release download does not require a write token. The scheduled check needs that authentication outside an interactive shell (for example, an existing `gh` keyring login). A temporary shell-only `GH_TOKEN` won't automatically be available to the timer. JobMutt never asks for or stores a token; it delegates downloads to `gh`.

Run this once as your regular user, not root. It fetches the reviewed bootstrap program by Git blob ID, verifies its digest, then verifies the latest binary with the release public key **before** executing it. It also enables an hourly systemd user timer. For manual updates instead, add `--no-timer` after `install`.

```bash
(
  set -euo pipefail
  installer=$(mktemp)
  trap 'rm -f "$installer"' EXIT
  gh api --hostname github.com repos/Gohostieee/JobMutt/git/blobs/4644b165448c0d974c6ec454b4ee736a79377ec0 --jq .content | base64 -d > "$installer"
  echo "c9b5125fedd7fd2e9f6779b5815e225b866e6aae45330909ea86d3cb94f401c4  $installer" | sha256sum -c -
  python3 -I "$installer" install
)
```

```bash
~/.local/share/jobmutt-release/JobMutt             # desktop
~/.local/share/jobmutt-release/jobmutt jobs list  # CLI, even with the desktop closed
```

To prefer the release CLI in your shell, add `export PATH="$HOME/.local/share/jobmutt-release:$PATH"` to your shell profile. No existing program in `~/.local/bin` is overwritten. A binary previously copied by `npm run cli:install`, an older desktop install, and a source checkout **do not bootstrap or update themselves**. The release uses the usual JobMutt workspace; quit an older desktop instance normally before opening the new desktop on that workspace. Desktop-only document/worker operations still need the desktop.

## How updates behave

After login and then hourly, the timer checks the latest published release. It compares stable versions, obtains the versioned `latest.json` and exact Linux asset from the fixed private repository, verifies Tauri's Minisign signature **and the signed file name and version**, and checks the new binary can run. Only then does it rename the new executable into place on the same filesystem. Both launchers pick it up on their next invocation. It never restarts a process, opens an app/data store to check for updates, or interrupts an edit, import or export. While an older desktop still owns a workspace, CLI commands may still use that desktop's existing IPC bridge.

```bash
~/.local/share/jobmutt-release/jobmutt --version
~/.local/share/jobmutt-release/jobmutt --check-update
~/.local/share/jobmutt-release/jobmutt --update
systemctl --user list-timers jobmutt-update.timer
journalctl --user -u jobmutt-update.service -n 20
```

With no newer version, nothing is replaced. Offline, authentication, disk, unsupported ABI, or signature failures leave the installed executable in place. Fix connectivity, `gh` authentication or system dependencies, then retry. Don't bypass a signature error: compare against the repository's release and contact the maintainer. Disable scheduled updates with `systemctl --user disable --now jobmutt-update.timer`; manual checks still work. Re-enable with `systemctl --user enable --now jobmutt-update.timer`.

To recover a damaged installation, disable the timer, move **only** `~/.local/share/jobmutt-release` aside, then run the pinned bootstrap again. No automatic downgrade is allowed. Do not delete `com.jobmutt.app`, profiles, resumes, Codex settings or any other application data. If the timer can't be enabled on this session, the installer reports an error after installing the verified program; run it again from your user session, or use manual updates.

## Maintainers

The [workflow](../.github/workflows/release.yml) builds with the pinned Node/Rust toolchains and the npm/Cargo lockfiles on Ubuntu 24.04. It tests the frontend, Rust API, simulated signed updates, standalone CLI and actual packaged desktop PDF workflow. Only the one checked executable is transferred to the publish job. Never build a release from a developer's dirty tree or with ignored local fonts. Classic-serif headings use the bundled OFL Libre Baskerville Bold.

PRs get read-only build/test jobs. Only a successful push to `main` (or a manual run **on main**) may use the `jobmutt-release` environment, restricted in GitHub to branch `main`. Keep `TAURI_SIGNING_PRIVATE_KEY` **only** in its environment secrets, not repository secrets. Keep a private offline backup of the owner-controlled signing key. Replacing it breaks verification for installed clients.

The bootstrap is `0.2.0`; subsequent versions are `0.2.<workflow run number>`. Keep the workflow identity and release series stable, or deliberately advance the series. Concurrent main builds are serialized; intermediate queued commits can be coalesced. The publisher refuses to move tags or clobber assets. It checks the source commit, stages a private draft, downloads the complete draft, compares the build bytes and verifies the signature/manifest before making it latest. A retry for an already-published commit/version changes nothing; a matching incomplete draft can resume. If a draft contains conflicting bytes, leave it for inspection and dispatch a fresh run on main for a new version.

This uses the [Tauri v2 signed updater format](https://v2.tauri.app/plugin/updater/) with the locked Tauri CLI signer and its authenticated version comment. The stock [updater plugin](https://docs.rs/tauri-plugin-updater/2.14.1/tauri_plugin_updater/) needs a running Tauri application handle and a supported bundle installer. It cannot update a separately copied CLI on Omarchy without starting the app. Rather than grant a webview release credentials or install a system package as root, both entry points use one user-owned native executable and a headless installer. The custom manifest key `linux-x86_64-native` intentionally does not advertise an AppImage. The [Tauri GitHub pipeline guide](https://v2.tauri.app/distribute/pipelines/github/) and [tauri-action v1.0.0](https://github.com/tauri-apps/tauri-action/tree/action-v1.0.0) describe automatic bundle publishing; this workflow uses a separate, credential-isolated signing/promotion step instead.
