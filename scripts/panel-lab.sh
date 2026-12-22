#!/bin/sh
# Lab only, never merged: the panel's + Block, and the contrast of every control.
s=0
mkdir -p evidence
AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=1 scripts/dev-panel-add.test.mjs \
  scripts/dev-panel-add-focus.test.mjs || s=1
A=$(ls scripts/dev-m3-a11y*.test.mjs scripts/*a11y*.test.mjs test/*a11y*.test.mjs 2>/dev/null | sort -u)
echo "a11y files: $A"
node --test --test-reporter=tap --test-concurrency=2 $A || s=1
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
