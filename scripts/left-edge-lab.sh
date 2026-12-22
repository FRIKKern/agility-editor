#!/bin/sh
# Lab only, never merged. The new browser test on main's code (it must fail), then with the change, then its neighbours.
s=0
here=$(git rev-parse HEAD)
git fetch -q --depth=1 origin main && git checkout -q FETCH_HEAD -- src scripts/lib || exit 1
echo "== main"
if AGILITY_EVIDENCE_DIR=evidence/before node --test --test-reporter=tap scripts/dev-left-edge.test.mjs; then
  echo "== main passed, so the test proves nothing"; s=1
fi
git checkout -q "$here" -- src scripts/lib
echo "== with the change"
AGILITY_EVIDENCE_DIR=evidence/after node --test --test-reporter=tap scripts/dev-left-edge.test.mjs || s=1
echo "== neighbours"
node --test --test-reporter=tap --test-concurrency=2 test/text-line.test.mjs test/article-parity.test.mjs \
  test/reader-measure.test.mjs test/reader-article.test.mjs test/canvas-fit.test.mjs \
  test/block-outline-contrast.test.mjs test/reader-heading-scale.test.mjs src/chrome/list-parity.test.mjs \
  src/chrome/callout-quote-parity.test.mjs scripts/dev-quote-look.test.mjs scripts/dev-rtl-words.test.mjs \
  scripts/dev-live-layout.test.mjs scripts/dev-type-matrix.test.mjs scripts/dev-narrow-insets.test.mjs || s=1
echo "== checks"
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
