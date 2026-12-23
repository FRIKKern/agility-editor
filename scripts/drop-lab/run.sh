export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap scripts/dev-panel-move.test.mjs; bad=$?
node scripts/drop-lab/print.mjs
node --test --test-reporter=tap scripts/drop-lab-half-covered.test.mjs 2>&1 | grep -E '^(not )?ok |^# [0-9]+: ' | sed 's/^/HALF /'
node --test --test-reporter=tap --test-concurrency=2 src/chrome/panel-move.test.mjs src/chrome/panel-line.test.mjs src/chrome/panel-line-words.test.mjs scripts/dev-panel-line-low.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-panel-add-focus.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-delete-block.test.mjs scripts/dev-reflow-320.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-panel-stays-put.test.mjs scripts/dev-inspector-short-window.test.mjs scripts/dev-panel-away.test.mjs || bad=1
exit $bad
