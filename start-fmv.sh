#!/bin/sh
# Linux launcher: sh start-fmv.sh
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then exec python3 server/fmv_server.py "$@"; fi
echo "Python 3 was not found. The manuals still open without it: open index.html in a browser."
exit 1
