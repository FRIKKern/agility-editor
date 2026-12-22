#!/bin/sh
# Lab only, never merged: the caret, the strip and the header test on the change.
s=0
mkdir -p evidence/change
AGILITY_EVIDENCE_DIR=evidence/change AGILITY_LINK_HEADER_CAPTURES=evidence/change node --test --test-reporter=tap \
  scripts/dev-pinned-still.test.mjs scripts/dev-pinned-tools.test.mjs scripts/dev-link-header-layout.test.mjs \
  test/pinned-tools.test.mjs test/header-room.test.mjs test/block-palette-popover.test.mjs || s=1
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
exit $s
