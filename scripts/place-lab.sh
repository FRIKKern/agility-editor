#!/bin/sh
# Lab only, never merged: the same measure on the reviewed code and on the change.
s=0
[ "$1" = old ] && cp scripts/keep-place-old.txt src/chrome/keep-place.js
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-words.test.mjs || s=1
if [ "$1" = new ]; then
  for i in 1 2 3; do cp scripts/dev-keep-place.test.mjs scripts/dev-kept-$i.test.mjs; done
  node --test --test-reporter=tap --test-concurrency=4 scripts/dev-keep-place.test.mjs scripts/dev-kept-*.test.mjs \
    scripts/dev-keep-place-gone.test.mjs || s=1
else
  node --test --test-reporter=tap --test-concurrency=1 scripts/dev-keep-place.test.mjs || true
  npx --no-install tsc -p jsconfig.json || s=1
fi
exit $s
