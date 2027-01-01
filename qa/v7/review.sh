#!/usr/bin/env bash
# Run from the checkout root with both loopback servers and AXE_JS as in README.md.
set -eu
: "${PORTAL_QA_OUTPUT:?Set PORTAL_QA_OUTPUT to a fresh directory outside Git}"
: "${AXE_JS:?Set AXE_JS to the local axe.min.js}"
: "${1:?Pass the extracted R3 directory}"
out=$(realpath -m "$PORTAL_QA_OUTPUT")
case "$out/" in "$PWD/"*) echo 'Keep QA results outside Git' >&2; exit 2;; esac
umask 077
mkdir -p "$out"
test ! -e "$out/status"
(cd "$1" && sha256sum --quiet -c SHA256SUMS)
echo 'package 0' > "$out/status"
failed=0
for suite in run library catalog independent routes affairs news notes-pilot listening studio visual interaction offline pages panels toop performance; do
  code=0
  python3 -B "qa/v7/$suite.py" > "$out/$suite.log" 2>&1 || code=$?
  echo "$suite $code" | tee -a "$out/status"
  if [ "$code" != 0 ]; then failed=1; fi
done
python3 -B qa/v7/reconcile.py "$1" "$out" "$out/acceptance-v6.csv"
exit "$failed"
