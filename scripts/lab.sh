#!/bin/sh
# Lab only, never merged.
s=0
export AGILITY_EVIDENCE_DIR=evidence
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
new) node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1
  t scripts/dev-save-words-still.test.mjs scripts/dev-box-keeps-words.test.mjs ;;
near) t test/paper-unsaved.test.mjs src/element/field-flow.test.mjs test/late-while-saving.test.mjs \
    test/sdk-paper.test.mjs test/sdk-unsaved.test.mjs src/element/*.test.mjs src/chrome/bar*.test.mjs \
    src/chrome/viewport*.test.mjs src/chrome/surface-switch*.test.mjs src/chrome/standalone*.test.mjs ;;
esac
exit $s
