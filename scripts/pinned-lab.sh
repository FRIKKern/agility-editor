#!/bin/sh
# Lab only, never merged: main's writing hint, then the change's.
mkdir -p evidence/main evidence/change
AGILITY_EVIDENCE_DIR=evidence/change node --test --test-reporter=tap scripts/pinned-hint.test.mjs
echo "== main"
git fetch -q --depth=1 origin main && rm -r src && git checkout -q FETCH_HEAD -- src
AGILITY_EVIDENCE_DIR=evidence/main node --test --test-reporter=tap scripts/pinned-hint.test.mjs
