#!/bin/sh
# Lab only, never merged: the panel's + Block, and the tests nearest to it.
s=0
mkdir -p evidence
AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=1 scripts/dev-panel-add.test.mjs \
  scripts/dev-panel-add-focus.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=2 test/block-palette-popover.test.mjs \
  scripts/dev-inspector-reach.test.mjs scripts/dev-palette-basics.test.mjs scripts/dev-palette-said.test.mjs \
  scripts/dev-keyboard-journey.test.mjs src/element/palette-mount.test.mjs src/chrome/palette-mount.test.mjs || s=1
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
