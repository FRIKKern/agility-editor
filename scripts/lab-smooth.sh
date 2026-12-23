# LAB, never merge. Nothing heavy from the press until the block has landed: checks, types, the near tests, and Chrome.
s=0; mkdir -p shots
node scripts/check.mjs 2>&1 | grep -v "^ok"; node node_modules/typescript/bin/tsc -p jsconfig.json | head -30
node --test --test-reporter=tap --test-concurrency=1 src/chrome/when-idle.test.mjs scripts/dev-held-idle.test.mjs scripts/dev-held-block.test.mjs scripts/dev-held-words.test.mjs || s=1
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap scripts/dev-held-idle.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=3 scripts/dev-safe-moves.test.mjs scripts/dev.test.mjs scripts/dev-held-panel.test.mjs \
  scripts/m2-captures.mjs scripts/dev-m1-draft.test.mjs src/chrome/surface-parity.test.mjs src/chrome/standalone-first-load.test.mjs \
  src/chrome/standalone-check-words.test.mjs src/chrome/mail-preview-view.test.mjs src/chrome/panel-away-drag.test.mjs test/block-handle.test.mjs || s=1
# On a machine that is loaded the cause must hold too.
for i in 1 2 3 4 5 6; do (while :; do :; done) & done
node --test --test-reporter=tap scripts/dev-held-idle.test.mjs scripts/dev-held-block.test.mjs scripts/dev-held-words.test.mjs | sed 's/^not ok/LOADED not ok/; s/^ok/LOADED ok/; s/^# /LOADED # /' || s=1
kill $(jobs -p) 2>/dev/null
exit $s
