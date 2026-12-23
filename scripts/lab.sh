#!/bin/sh
# Lab only, never merged: the empty page in Chrome with the cursor, the panel and the look, and the tests beside it.
s=0; mkdir -p evidence
export AGILITY_EVIDENCE_DIR=evidence
case "$1" in
pictures) node --test --test-reporter=tap --test-concurrency=2 scripts/dev-new-page.test.mjs scripts/dev-empty-page.test.mjs \
    scripts/dev-reset-undo.test.mjs scripts/dev-undo-reset-offer.test.mjs scripts/dev-replace-sample-words.test.mjs \
    scripts/dev-publish-request.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-tap-outside.test.mjs || s=1 ;;
beside) node --test --test-reporter=tap --test-concurrency=2 $(cat scripts/lab-beside.txt) || s=1 ;;
near) node --test --test-reporter=tap $(cat scripts/lab-near.txt) > near.txt || s=1
  grep -E '^ *not ok|^# (tests|pass|fail)' near.txt; sed -n '/^not ok/,/^  \.\.\./p' near.txt | head -400 ;;
esac
exit $s
