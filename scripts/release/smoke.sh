#!/usr/bin/env bash
set -euo pipefail
cd /work/src
[[ $(/release/JobMutt --release-version) == "$2" ]]
[[ $(/release/JobMutt --release-source) == "jobmutt-release-source:$1" ]]
ln -s /release/JobMutt /tmp/jobmutt
/tmp/jobmutt --data-dir "$(mktemp -d)" jobs list
export DISPLAY=:99 XDG_RUNTIME_DIR=/tmp/runtime GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1
export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json
mkdir -m700 "$XDG_RUNTIME_DIR"
mkdir -m1777 /tmp/.X11-unix
Xvfb "$DISPLAY" -screen 0 1280x800x24 -nolisten tcp -extension GLX &
xpid=$!
trap 'kill "$xpid" 2>/dev/null || true' EXIT
for i in {1..100}; do kill -0 "$xpid"; [[ -S /tmp/.X11-unix/X99 ]] && break; sleep .05; done
test -S /tmp/.X11-unix/X99
export JOBMUTT_VERIFY_APP=/release/JobMutt JOBMUTT_VERIFY_CLI=/tmp/jobmutt
dbus-run-session -- node scripts/verify-cli-workflow.mjs
