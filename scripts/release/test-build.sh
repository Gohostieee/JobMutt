#!/usr/bin/env bash
set -euo pipefail
sha=$1
export JOBMUTT_RELEASE_VERSION=$2
git clone --quiet --no-hardlinks /origin.git /work/src
cd /work/src
git checkout --quiet --detach "$sha"
test "$(git rev-parse HEAD)" = "$sha"
npm ci --offline --no-audit --no-fund
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
python3 -B -m unittest discover -s scripts/release -p test_update.py
bash /recipe/build.sh /work/out
