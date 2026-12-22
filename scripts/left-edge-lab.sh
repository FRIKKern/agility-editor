#!/bin/sh
# Lab only, never merged. The new browser tests on main and on the first reviewed version (both must fail), then with
# the change, then the tests next to it.
s=0
here=$(git rev-parse HEAD)
old() {
  git fetch -q --depth=1 origin "$1" && git checkout -q FETCH_HEAD -- src scripts/lib || exit 1
  echo "== $2"
  if AGILITY_EVIDENCE_DIR="evidence/$2" node --test --test-reporter=tap --test-concurrency=1 $3; then
    echo "== $2 passed, so the test proves nothing"; s=1
  fi
  git checkout -q "$here" -- src scripts/lib
}
old main main "scripts/dev-left-edge.test.mjs"
old 728e9bf13c2deda7f9be3c7742c21fce9431a49a reviewed "scripts/dev-list-room.test.mjs"
echo "== change"
AGILITY_EVIDENCE_DIR=evidence/change node --test --test-reporter=tap --test-concurrency=2 \
  scripts/dev-left-edge.test.mjs scripts/dev-list-room.test.mjs || s=1
echo "== neighbours"
node --test --test-reporter=tap --test-concurrency=2 test/text-line.test.mjs test/article-parity.test.mjs \
  test/reader-measure.test.mjs test/reader-article.test.mjs test/canvas-fit.test.mjs \
  test/block-outline-contrast.test.mjs test/reader-heading-scale.test.mjs src/chrome/list-parity.test.mjs \
  src/canvas/list-reads.test.mjs src/chrome/callout-quote-parity.test.mjs scripts/dev-quote-look.test.mjs \
  scripts/dev-rtl-words.test.mjs scripts/dev-live-layout.test.mjs scripts/dev-type-matrix.test.mjs \
  scripts/dev-narrow-insets.test.mjs scripts/live-list.test.mjs || s=1
echo "== checks"
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
