#!/usr/bin/env bash
# Runs the browser tests. On machines without Chromium's system libraries (and no sudo), point QPREP_BROWSER_LIBS at a folder containing them.
LIBS="${QPREP_BROWSER_LIBS:-$HOME/.cache/qprep-browser-libs/root/usr/lib/x86_64-linux-gnu}"
[ -d "$LIBS" ] && export LD_LIBRARY_PATH="$LIBS:$LD_LIBRARY_PATH"
exec npx playwright test "$@"
