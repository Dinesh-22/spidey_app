#!/bin/sh
# Rebuild and restart the local production server used by the browser tools (port 3111).
cd "$(dirname "$0")/.." || exit 1
[ -f .next/halyard.pid ] && kill "$(cat .next/halyard.pid)" 2>/dev/null
npx next build > .next-build.log 2>&1 || { grep -vE '^\s*$' .next-build.log | tail -30; exit 1; }
nohup node node_modules/next/dist/bin/next start -p 3111 > .next/server.log 2>&1 &
echo $! > .next/halyard.pid
for i in 1 2 3 4 5 6 7 8 9 10; do curl -sf -o /dev/null http://localhost:3111/ && exit 0; sleep 0.4; done; exit 1
