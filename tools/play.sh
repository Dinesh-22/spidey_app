#!/bin/sh
# Builds if needed, serves on port 3111 and opens the game in its own Chrome window on the NVIDIA GPU.
# On PRIME "on-demand" laptops a normal browser window renders on the Intel GPU, which is several times slower.
cd "$(dirname "$0")/.." || exit 1
curl -sf -o /dev/null http://localhost:3111/ || ./tools/rebuild.sh || exit 1
for c in google-chrome google-chrome-stable chromium chromium-browser; do command -v "$c" >/dev/null && CHROME=$c && break; done
[ -n "$CHROME" ] || { echo "Chrome was not found. Open http://localhost:3111/ yourself."; exit 1; }
# Chrome picks its GPU through EGL, so the NVIDIA EGL driver has to be named; the usual GLX offload variables alone break it.
EGL=/usr/share/glvnd/egl_vendor.d/10_nvidia.json
if command -v nvidia-smi >/dev/null && [ -f "$EGL" ]; then
  export __NV_PRIME_RENDER_OFFLOAD=1 __VK_LAYER_NV_optimus=NVIDIA_only __EGL_VENDOR_LIBRARY_FILENAMES="$EGL"; set -- --use-angle=gl-egl "$@"
else echo "No NVIDIA driver found: the game will use the default GPU."; fi
# A separate profile is required: an already running Chrome would open the page in its own (Intel) GPU process.
exec "$CHROME" --user-data-dir="${XDG_CACHE_HOME:-$HOME/.cache}/halyard-chrome" --no-first-run --no-default-browser-check --ignore-gpu-blocklist --app=http://localhost:3111/ "$@"
