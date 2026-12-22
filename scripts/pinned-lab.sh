#!/bin/sh
# Lab only, never merged: the reviewed version against the new tests, the change, and its neighbours.
s=0
mkdir -p evidence/old evidence/change
run() { node --test --test-reporter=tap --test-concurrency="$1" $2 || s=1; }
case "$1" in
old)
  AGILITY_EVIDENCE_DIR=evidence/old run 1 scripts/pinned-probe.test.mjs
  git fetch -q --depth=1 origin 71e2594a553130902796e470fc5b85bbd4366a7e && rm -r src && git checkout -q FETCH_HEAD -- src
  AGILITY_EVIDENCE_DIR=evidence/old run 1 "scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs" ;;
change)
  AGILITY_EVIDENCE_DIR=evidence/change run 1 "scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs
    scripts/dev-pinned-still.test.mjs scripts/dev-pinned-tools.test.mjs test/pinned-tools.test.mjs"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1 ;;
near)
  run 2 "$(cat scripts/pinned-near.txt)" ;;
esac
exit $s
