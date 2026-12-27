#!/bin/bash
# Local CI. Node 22, ffmpeg, Chromium, Playwright, Python, and axe-core.
set -euo pipefail
: "${PORTAL_QA_OUTPUT:?outside checkout}" "${AXE_JS:?absolute path to axe.min.js}"
mkdir -p "$PORTAL_QA_OUTPUT"
for t in run pages scales visual interaction owner-review offline panels studio listening library toop news affairs routes catalog notes-pilot production-outputs performance; do
  python3 -B "qa/v7/$t.py" >"$PORTAL_QA_OUTPUT/$t.log" 2>&1 || { echo "FAIL $t"; exit 1; }
  echo "PASS $t"
done
# Start the independent package first and provide KIT_DIR for the extracted portal.
if test -n "${KIT_DIR:-}"; then python3 -B qa/v7/independent.py; python3 -B qa/v7/host_resources.py; fi
if [[ "$(uname -s)" == Linux && "$(id -u)" != 0 ]]; then
  node qa/v7/report-recovery.js >"$PORTAL_QA_OUTPUT/report-recovery.log" 2>&1
  echo "PASS report-recovery"
else
  echo "SKIP report-recovery (requires unprivileged Linux user)"
fi
node --test clients/connection/test-phone.cjs >"$PORTAL_QA_OUTPUT/phone.log" 2>&1
