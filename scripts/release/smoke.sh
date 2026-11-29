#!/usr/bin/env bash
set -euo pipefail
cd /work/src
[[ $(/release/JobMutt --release-version) == "$2" ]]
[[ $(/release/JobMutt --release-source) == "jobmutt-release-source:$1" ]]
ln -s /release/JobMutt /tmp/jobmutt
/tmp/jobmutt --data-dir "$(mktemp -d)" jobs list
export DISPLAY=:99 XDG_RUNTIME_DIR=/tmp/runtime GDK_BACKEND=x11
mkdir -m700 "$XDG_RUNTIME_DIR"
Xvfb "$DISPLAY" -screen 0 1280x800x24 -nolisten tcp &
xpid=$!
trap 'kill "$xpid" 2>/dev/null || true' EXIT
for i in {1..100}; do [[ -S /tmp/.X11-unix/X99 ]] && break; sleep .05; done
export JOBMUTT_VERIFY_APP=/release/JobMutt JOBMUTT_VERIFY_CLI=/tmp/jobmutt
dbus-run-session -- node scripts/verify-cli-workflow.mjs
