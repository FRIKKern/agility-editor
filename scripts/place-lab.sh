#!/bin/sh
# Lab only, never merged: the two files as they are in the PR, two at a time, then the checks and the types.
s=0
rm scripts/dev-words.test.mjs
npx --no-install tsc -p jsconfig.json || s=1
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-keep-place.test.mjs \
  scripts/dev-keep-place-gone.test.mjs src/chrome/block-palette-words.test.mjs || s=1
git checkout -q scripts/dev-words.test.mjs
node scripts/check.mjs || true
exit $s
