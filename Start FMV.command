#!/bin/sh
# macOS launcher: double-click in Finder (first time: right-click > Open).
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then exec python3 server/fmv_server.py "$@"; fi
echo "Python 3 was not found. The manuals still open without it: double-click index.html."
echo "To use the map, install Python 3 (python.org) and run this again."
read -r _
