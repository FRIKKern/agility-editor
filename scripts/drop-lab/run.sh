export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap scripts/dev-panel-move.test.mjs; bad=$?
node scripts/drop-lab/print.mjs
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-inspector-short-window.test.mjs scripts/dev-inspector-apply.test.mjs scripts/dev-suggested-target.test.mjs scripts/dev-inspector-tall-field.test.mjs scripts/dev-inspector-last-field.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-form-stays.test.mjs scripts/dev-inspector-reach.test.mjs || bad=1
exit $bad
