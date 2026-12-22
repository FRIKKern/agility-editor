#!/bin/sh
# Lab only, never merged.
s=0; mkdir -p evidence/change
export AGILITY_EVIDENCE_DIR=evidence/change
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
ways) node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1
  t scripts/dev-box-way-out.test.mjs scripts/dev-box-keeps-words.test.mjs scripts/dev-panel-keeps-words.test.mjs ;;
note) t scripts/dev-save-words-note.test.mjs ;;
before) echo "== as reviewed: every case but the last way back must be red"
  git fetch -q --depth=1 origin d6e04422749b5d825fde4e6040deaabf2b8f9963 \
    && git checkout -q FETCH_HEAD -- src/chrome/paragraph-editor.js src/chrome/bar.js src/chrome/surface-switch.js || exit 1
  AGILITY_EVIDENCE_DIR=evidence/before node --test --test-reporter=tap scripts/dev-box-way-out.test.mjs > old.txt
  cat old.txt; [ $(grep -c '^not ok ' old.txt) = $(grep -cE '^(not )?ok ' old.txt) ] || s=1 ;;
new) t scripts/dev-box-way-out.test.mjs scripts/dev-panel-keeps-words.test.mjs scripts/dev-box-keeps-words.test.mjs scripts/dev-save-words-beside.test.mjs scripts/dev-save-words-still.test.mjs ;;
proof) TEXT_OWNER_ONLY='form open|the form|empty form|text open|bar moves|panel field|told of while|a block that Undo|another title|be applied' \
    node --test --test-reporter=tap scripts/text-owner-proof.mjs || s=1 ;;
near) t src/element/*.test.mjs src/chrome/bar*.test.mjs src/chrome/viewport*.test.mjs src/chrome/surface-switch*.test.mjs \
    src/chrome/standalone*.test.mjs src/chrome/block-inspector*.test.mjs src/chrome/binding*.test.mjs $(ls test/*.test.mjs | grep -v ci-list) ;;
esac
exit $s
