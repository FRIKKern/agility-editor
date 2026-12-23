export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-panel-rest.test.mjs src/chrome/panel-away*.test.mjs src/chrome/write-hint.test.mjs; bad=$?
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-place-fields.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-width-tools-text.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-undo-reset-offer.test.mjs scripts/dev-panel-away.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-inspector-words.test.mjs || bad=1
node scripts/drop-lab/print.mjs
exit $bad
