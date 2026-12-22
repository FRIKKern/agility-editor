#!/bin/sh
# Lab only, never merged: the reload and the check, with the reviewed parts and with the change, beside #1004.
s=0
mkdir -p evidence
run() { node --test --test-reporter=tap --test-concurrency=1 $1 || s=1; }
MINE="scripts/dev-keep-place-gone.test.mjs scripts/dev-check-answer.test.mjs scripts/dev-keep-place.test.mjs"
if [ "$1" = old ]; then
  git fetch -q --depth=1 origin 6963dffa752194e4e7af8e4bd2b1a0529924a0e6
  for f in keep-place check-answer; do git show FETCH_HEAD:src/chrome/$f.js > src/chrome/$f.js; done
  run "$MINE"
else
  AGILITY_EVIDENCE_DIR=evidence run "$MINE"
  run "scripts/dev-check-says-result.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-publish-focus.test.mjs
    scripts/dev-publish-next-in-view.test.mjs scripts/dev-save-words-beside.test.mjs
    scripts/dev-save-words-still.test.mjs"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1
fi
exit $s
