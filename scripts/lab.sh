#!/bin/sh
# Lab only, never merged.
s=0; mkdir -p evidence/change evidence/before
export AGILITY_EVIDENCE_DIR=evidence/change
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
new) node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1
  t scripts/dev-save-words-note.test.mjs scripts/dev-save-words-beside.test.mjs scripts/dev-save-words-still.test.mjs ;;
old) echo "== the note as it was: the reviewer's cases must be red"
  git fetch -q --depth=1 origin 463a9427b25879f5cb10a4ed1e74bceb7406120b \
    && git checkout -q FETCH_HEAD -- src/element/key-note.js || exit 1
  AGILITY_EVIDENCE_DIR=evidence/before node --test --test-reporter=tap scripts/dev-save-words-note.test.mjs > old.txt
  cat old.txt; [ $(grep -c '^not ok ' old.txt) -ge 3 ] || s=1 ;;
near) t src/element/key-note*.test.mjs src/element/heading-writing.test.mjs src/element/move-says-both.test.mjs \
    src/element/article-*.test.mjs src/element/undo-said.test.mjs $(git grep -lE "key-note" -- 'scripts/*.test.mjs' 'test/*.test.mjs') ;;
esac
exit $s
