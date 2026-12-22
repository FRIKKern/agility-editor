#!/bin/sh
# Lab only, never merged: the panel's + Block, on the reviewed version and with the change.
s=0
mkdir -p evidence
if [ "$1" = old ]; then
  git fetch -q --depth=1 origin e84f60bec41dbe71aaffc2871e930c6793abe23b && rm -r src && git checkout -q FETCH_HEAD -- src
  node --test --test-reporter=tap --test-concurrency=1 scripts/dev-panel-add-focus.test.mjs || s=1
  exit $s
fi
AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=1 scripts/dev-panel-add.test.mjs \
  scripts/dev-panel-add-focus.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-m3-a11y*.test.mjs scripts/m3-a11y*.test.mjs || s=1
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
