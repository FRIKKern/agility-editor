#!/bin/sh
# Lab only, never merged.
s=0
if [ "$1" = why ]; then
  node --test --test-reporter=tap scripts/dev-why.test.mjs || s=1
  npx --no-install tsc -p jsconfig.json; node scripts/check.mjs || s=1
else
  for i in 1 2 3; do cp scripts/dev-keep-place-gone.test.mjs scripts/dev-gone-$i.test.mjs; done
  # Four at once on a small machine: slower than any shard.
  node --test --test-reporter=tap --test-concurrency=4 scripts/dev-keep-place-gone.test.mjs scripts/dev-gone-*.test.mjs || s=1
  node --test --test-reporter=tap --test-concurrency=1 scripts/dev-keep-place.test.mjs || s=1
fi
exit $s
