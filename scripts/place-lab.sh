#!/bin/sh
# Lab only, never merged: the reload and the check, before and after.
s=0
mkdir -p evidence
run() { node --test --test-reporter=tap --test-concurrency=1 $1 || s=1; }
if [ "$1" = old ]; then
  git fetch -q --depth=1 origin 200307a4b7758d1c0fef22fbb7429088ee48dbc5 && rm -r src && git checkout -q FETCH_HEAD -- src
  run "scripts/dev-keep-place.test.mjs scripts/dev-check-answer.test.mjs"
else
  export AGILITY_EVIDENCE_DIR=evidence
  run "scripts/dev-keep-place.test.mjs scripts/dev-check-answer.test.mjs"
  unset AGILITY_EVIDENCE_DIR
  run "scripts/dev-check-says-result.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-publish-focus.test.mjs
    scripts/dev-publish-next-in-view.test.mjs src/chrome/standalone-shell.test.mjs
    src/chrome/block-palette-words.test.mjs src/chrome/block-palette.test.mjs"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1
fi
exit $s
