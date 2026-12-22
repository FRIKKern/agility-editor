#!/bin/sh
# Lab only, never merged: main and the reviewed version against the new tests, the change, and its neighbours.
s=0
mkdir -p evidence/old evidence/change
run() { node --test --test-reporter=tap --test-concurrency="$1" $2 || s=1; }
at() { git fetch -q --depth=1 origin "$1" && rm -r src && git checkout -q FETCH_HEAD -- src; }
case "$1" in
old)
  at 8abfe2a953caf05ee28ccdcd42fe53a50266e77a
  echo "== main"
  run 1 scripts/pinned-probe.test.mjs
  node --test --test-reporter=tap --test-name-pattern='Tab' scripts/dev-pinned-room.test.mjs \
    scripts/dev-pinned-beside.test.mjs || s=1
  at 71e2594a553130902796e470fc5b85bbd4366a7e
  echo "== reviewed"
  AGILITY_EVIDENCE_DIR=evidence/old run 1 "scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs" ;;
change)
  AGILITY_EVIDENCE_DIR=evidence/change run 1 "scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs
    scripts/dev-pinned-still.test.mjs scripts/dev-pinned-tools.test.mjs test/pinned-tools.test.mjs"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1 ;;
near)
  run 2 "$(cat scripts/pinned-near.txt)" ;;
saving)
  run 2 "test/typing-while-saving.test.mjs test/late-while-saving.test.mjs test/open-text-while-saving.test.mjs
    test/own-marks-while-saving.test.mjs test/steps-while-saving.test.mjs src/element/write-while-saving.test.mjs
    scripts/dev-slow-save.test.mjs scripts/dev-inspector-save-fails.test.mjs" ;;
esac
exit $s
