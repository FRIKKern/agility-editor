#!/bin/sh
# Lab only, never merged. The text box test on the second reviewed version (it must fail), then with the change.
s=0
here=$(git rev-parse HEAD)
git fetch -q --depth=1 origin ed3bc4f298309b5e9825bffb9e7a9028ac305531 && git checkout -q FETCH_HEAD -- src || exit 1
echo "== reviewed"
if AGILITY_EVIDENCE_DIR=evidence/reviewed node --test --test-reporter=tap scripts/dev-text-box-still.test.mjs; then
  echo "== reviewed passed, so the test proves nothing"; s=1
fi
git checkout -q "$here" -- src
echo "== change"
AGILITY_EVIDENCE_DIR=evidence/change node --test --test-reporter=tap --test-concurrency=2 \
  scripts/dev-text-box-still.test.mjs scripts/dev-left-edge.test.mjs scripts/dev-list-room.test.mjs \
  scripts/dev-quote-look.test.mjs scripts/dev-rtl-words.test.mjs test/text-line.test.mjs test/reader-article.test.mjs \
  test/block-outline-contrast.test.mjs test/article-parity.test.mjs src/chrome/callout-quote-parity.test.mjs || s=1
echo "== checks"
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
