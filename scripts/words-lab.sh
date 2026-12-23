#!/bin/sh
# Lab only, never merged: texts that aren't taken, and texts that lost their place, with pictures.
s=0; mkdir -p evidence; export AGILITY_EVIDENCE_DIR=evidence
t() { node --test --test-reporter=tap --test-concurrency=1 "$@" || s=1; }
case "$1" in
recovered)
  t scripts/dev-recovered-text.test.mjs scripts/dev-not-taken.test.mjs scripts/dev-save-conflict.test.mjs ;;
bar)
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1
  t scripts/dev-note-sentences.test.mjs scripts/dev-note-place.test.mjs scripts/dev-said-in-use.test.mjs
  t scripts/dev-view-still.test.mjs scripts/dev-publish-why.test.mjs scripts/dev-copy-keeps-words.test.mjs ;;
esac
exit $s
