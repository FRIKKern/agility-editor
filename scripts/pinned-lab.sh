#!/bin/sh
# Lab only, never merged: main's cost first, then the change's.
s=0
here=$(git rev-parse HEAD)
mkdir -p evidence/main evidence/change evidence/near
if [ "$1" = measure ]; then
  git fetch -q --depth=1 origin main && git checkout -q FETCH_HEAD -- src || exit 1
  echo "== main"
  AGILITY_EVIDENCE_DIR=evidence/main node --test --test-reporter=tap scripts/dev-pinned-tools.test.mjs \
    scripts/dev-pinned-still.test.mjs && { echo "== main passed, so the test proves nothing"; s=1; }
  git checkout -q "$here" -- src
  echo "== change"
  AGILITY_EVIDENCE_DIR=evidence/change node --test --test-reporter=tap scripts/dev-pinned-tools.test.mjs \
    scripts/dev-pinned-still.test.mjs test/pinned-tools.test.mjs || s=1
  echo "== checks"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1
else
  AGILITY_EVIDENCE_DIR=evidence/near node --test --test-reporter=tap --test-concurrency=2 test/header-room.test.mjs test/block-palette-popover.test.mjs \
    scripts/dev-docked-tab.test.mjs scripts/dev-link-header-proposed.test.mjs scripts/dev-bar-undo-reach.test.mjs \
    scripts/dev-focus-scroll.test.mjs scripts/dev-viewport-phone.test.mjs scripts/dev-canvas-text-phone.test.mjs \
    scripts/dev-palette-basics.test.mjs scripts/dev-keyboard-journey.test.mjs scripts/dev-preview-dock-room.test.mjs \
    scripts/dev-preview-dock-states.test.mjs scripts/dev-keyboard-move-top.test.mjs || s=1
fi
exit $s
