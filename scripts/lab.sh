#!/bin/sh
# Lab only, never merged: the empty page in Chrome, with pictures, and the browser tests beside it.
s=0; mkdir -p evidence
export AGILITY_EVIDENCE_DIR=evidence
case "$1" in
pictures) node --test --test-reporter=tap --test-concurrency=2 scripts/dev-new-page.test.mjs scripts/dev-empty-page.test.mjs \
    scripts/dev-reset-undo.test.mjs scripts/dev-undo-reset-offer.test.mjs scripts/dev-replace-sample-words.test.mjs \
    scripts/dev-publish-request.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-tap-outside.test.mjs || s=1 ;;
esac
exit $s
