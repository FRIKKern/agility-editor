export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-blank-rest.test.mjs scripts/dev-panel-rest.test.mjs scripts/dev-press-at-foot.test.mjs src/chrome/panel-away*.test.mjs src/chrome/write-hint.test.mjs; bad=$?
node scripts/drop-lab/print.mjs
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-panel-away.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-undo-reset-offer.test.mjs scripts/dev-width-tools-text.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-publish-pair.test.mjs scripts/dev-view-still.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-fields-persist.test.mjs scripts/dev-writing-edges.test.mjs || bad=1
sed -i 's/const REST = 300, SECOND = 800/const REST = 0, SECOND = 0/' src/chrome/panel-away.js; echo "CONTROL: without the wait and the guard"
node --test --test-reporter=tap scripts/dev-press-at-foot.test.mjs 2>&1 | grep -E '^(not )?ok |error:|nothing is deleted' | sed 's/^/CONTROL /'
exit $bad
