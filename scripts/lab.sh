#!/bin/sh
# Lab only, never merged.
s=0
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
new)
  AGILITY_EVIDENCE_DIR=evidence/change t scripts/dev-save-words-still.test.mjs
  echo "== a press isn't held: the press case must be red"
  sed -i "s/for (const type of \['pointerdown', 'mousedown'\]).*//" src/chrome/save-place.js
  node --test --test-reporter=tap --test-name-pattern=pressed scripts/dev-save-words-still.test.mjs && s=1
  echo "== main's src: every case must be red"
  git fetch -q --depth=1 origin main && git checkout -q FETCH_HEAD -- src
  AGILITY_EVIDENCE_DIR=evidence/main node --test --test-reporter=tap scripts/dev-save-words-still.test.mjs && s=1 ;;
near) t scripts/dev-save-conflict.test.mjs scripts/dev-conflict-phone.test.mjs scripts/dev-undo-note.test.mjs \
    scripts/dev-inspector-save-fails.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-draft-size.test.mjs \
    scripts/dev-save-leave.test.mjs scripts/dev-reset-block-focus.test.mjs scripts/dev-history-reload-undo.test.mjs \
    scripts/dev-empty-page.test.mjs scripts/dev-preview-dock-room.test.mjs scripts/dev-bar-undo-reach.test.mjs \
    test/standalone-refused.test.mjs test/undo-storage-note.test.mjs test/late-while-saving.test.mjs \
    src/chrome/standalone-*.test.mjs src/element/write-while-saving.test.mjs ;;
esac
exit $s
