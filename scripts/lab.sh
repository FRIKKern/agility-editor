#!/bin/sh
# Lab only, never merged.
s=0; mkdir -p evidence/change
export AGILITY_EVIDENCE_DIR=evidence/change
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
note) t scripts/dev-save-words-note.test.mjs ;;
new) t scripts/dev-panel-keeps-words.test.mjs scripts/dev-box-keeps-words.test.mjs scripts/dev-save-words-beside.test.mjs scripts/dev-save-words-still.test.mjs ;;
proof) TEXT_OWNER_ONLY='form open|the form|empty form|text open|bar moves|panel field|told of while|a block that Undo|another title|be applied' \
    node --test --test-reporter=tap scripts/text-owner-proof.mjs || s=1 ;;
near) t src/element/*.test.mjs src/chrome/bar*.test.mjs src/chrome/viewport*.test.mjs src/chrome/surface-switch*.test.mjs \
    src/chrome/standalone*.test.mjs src/chrome/block-inspector*.test.mjs src/chrome/binding*.test.mjs $(ls test/*.test.mjs | grep -v ci-list) ;;
esac
exit $s
