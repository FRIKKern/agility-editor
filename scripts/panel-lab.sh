#!/bin/sh
# Lab only, never merged: the panel's + Block.
s=0
mkdir -p evidence
AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=1 scripts/dev-panel-add.test.mjs \
  scripts/dev-panel-add-focus.test.mjs || s=1
exit $s
