#!/bin/sh
# Lab only, never merged: the panel's + Block, on the reviewed version and with the change.
s=0
mkdir -p evidence
git fetch -q --depth=1 origin c8dc9d458a503a5155b7b8342f45a9abcae6f393 && mkdir old && git archive FETCH_HEAD src | tar x -C old
mv src new-src && mv old/src src
echo "== c8dc9d45, which must fail"
node --test --test-reporter=tap --test-name-pattern='Undo by keys' scripts/dev-panel-add.test.mjs && s=1
rm -r src && mv new-src src && rm -r old
echo "== change"
AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=1 scripts/dev-panel-add.test.mjs \
  scripts/dev-panel-add-focus.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-m3-a11y*.test.mjs scripts/m3-a11y*.test.mjs || s=1
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
