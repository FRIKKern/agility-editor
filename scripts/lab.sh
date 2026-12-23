#!/bin/sh
# Lab only, never merged: Reset, Undo reset and Load in Chrome, with pictures, and random orders.
s=0; mkdir -p evidence
export AGILITY_EVIDENCE_DIR=evidence
case "$1" in
pictures) node --test --test-reporter=tap --test-concurrency=2 scripts/dev-undo-reset-offer.test.mjs scripts/dev-calm-follow.test.mjs \
    test/undo-storage-note.test.mjs scripts/dev-undo-note.test.mjs scripts/dev-photo-replaced.test.mjs scripts/dev-save-conflict.test.mjs \
    scripts/dev-conflict-phone.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-note-sentences.test.mjs || s=1 ;;
orders) RESET_RUNS=400 node --test --test-reporter=tap test/reset-random-orders.test.mjs > orders.txt || s=1
  grep -E '^ *not ok|^# (tests|pass|fail)|words$|seed [0-9]+: ' orders.txt | head -80 ;;
esac
exit $s
