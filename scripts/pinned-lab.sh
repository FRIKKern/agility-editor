#!/bin/sh
# Lab only, never merged: the last fault found, on the version before it was fixed; the change; its neighbours.
s=0
mkdir -p evidence/change
run() { node --test --test-reporter=tap --test-concurrency="$1" $2 || s=1; }
case "$1" in
old)
  git fetch -q --depth=1 origin 86af672201a88f8f832b5bd08ccec65c535ab4a0 && rm -r src && git checkout -q FETCH_HEAD -- src
  node --test --test-reporter=tap --test-name-pattern='taller than the window' scripts/dev-pinned-room.test.mjs || s=1 ;;
change)
  AGILITY_EVIDENCE_DIR=evidence/change run 1 "scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs
    scripts/dev-pinned-still.test.mjs scripts/dev-pinned-tools.test.mjs test/pinned-tools.test.mjs"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1 ;;
near)
  run 2 "$(cat scripts/pinned-near.txt) scripts/dev-check-says-result.test.mjs" ;;
esac
exit $s
