#!/usr/bin/env bash
set -euo pipefail
: "${JOBMUTT_RELEASE_VERSION:?Supply the version that will be signed}"
[[ $JOBMUTT_RELEASE_VERSION =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
[[ $(uname -sm) == 'Linux x86_64' ]]
git diff --quiet HEAD --
if [[ -n $(git ls-files --others --exclude-standard) || -n $(git ls-files --others -- public/) ]]; then
  echo 'Release builds require a clean checkout without local assets (including ignored fonts).' >&2
  exit 1
fi
npm run typecheck
node_modules/.bin/vite build
install -Dm644 vendor/reactive-resume/LICENSE dist/licenses/reactive-resume.txt
install -Dm644 node_modules/@fontsource-variable/geist/LICENSE dist/licenses/geist.txt
export TAURI_CONFIG="{\"version\":\"$JOBMUTT_RELEASE_VERSION\"}"
export JOBMUTT_RELEASE_SOURCE="jobmutt-release-source:$(git rev-parse HEAD)"
cargo build --manifest-path src-tauri/Cargo.toml --locked --release --features custom-protocol --bin jobmutt
target=$(cargo metadata --manifest-path src-tauri/Cargo.toml --no-deps --format-version 1 | jq -r .target_directory)
install -Dm755 "$target/release/jobmutt" "${1:?Supply the output directory}/JobMutt-linux-x86_64"
printf '\0jobmutt-release-v1:%s:%s\n' "$JOBMUTT_RELEASE_VERSION" "$(git rev-parse HEAD)" >> "$1/JobMutt-linux-x86_64"
[[ $("$1/JobMutt-linux-x86_64" --release-version) == "$JOBMUTT_RELEASE_VERSION" ]]
[[ $("$1/JobMutt-linux-x86_64" --release-source) == "$JOBMUTT_RELEASE_SOURCE" ]]
