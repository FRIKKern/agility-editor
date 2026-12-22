#!/bin/sh
# Lab only, never merged.
s=0; mkdir -p evidence/change evidence/reviewed evidence/main
export AGILITY_EVIDENCE_DIR=evidence/change
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
new) node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1
  t scripts/dev-save-words-beside.test.mjs scripts/dev-save-words-still.test.mjs ;;
old) echo "== src of the reviewed version: every case must be red"
  git fetch -q --depth=1 origin dc3ee90d1388fcde83a314081fac9d1687b785a6 \
    && git checkout -q FETCH_HEAD -- src/chrome/save-place.js src/chrome/standalone-save-state.js src/chrome/standalone-conflict.js || exit 1
  AGILITY_EVIDENCE_DIR=evidence/reviewed node --test --test-reporter=tap scripts/dev-save-words-beside.test.mjs \
    > old.txt; cat old.txt; [ $(grep -c '^not ok ' old.txt) = 12 ] || s=1
  echo "== main: every case that measures the bar must be red"
  git fetch -q --depth=1 origin 60efd6fd1298fb79245a135dc5286534fb3e0497 \
    && git checkout -q FETCH_HEAD -- src/chrome/standalone-save-state.js src/chrome/standalone-conflict.js || exit 1
  AGILITY_EVIDENCE_DIR=evidence/main node --test --test-reporter=tap scripts/dev-save-words-still.test.mjs > old.txt
  cat old.txt; [ $(grep -c '^not ok ' old.txt) = 7 ] || s=1 ;;
proof) TEXT_OWNER_ONLY='bar moves|in a corner' node --test --test-reporter=tap scripts/text-owner-proof.mjs || s=1 ;;
near) t scripts/dev-save-conflict.test.mjs scripts/dev-conflict-phone.test.mjs scripts/dev-undo-note.test.mjs \
    scripts/dev-inspector-save-fails.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-draft-size.test.mjs \
    scripts/dev-save-leave.test.mjs scripts/dev-reset-block-focus.test.mjs scripts/dev-history-reload-undo.test.mjs \
    scripts/dev-empty-page.test.mjs scripts/dev-preview-dock-room.test.mjs scripts/dev-bar-undo-reach.test.mjs \
    test/standalone-refused.test.mjs test/undo-storage-note.test.mjs test/late-while-saving.test.mjs \
    src/chrome/standalone-*.test.mjs src/element/write-while-saving.test.mjs ;;
esac
exit $s
