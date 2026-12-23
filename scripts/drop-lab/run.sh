export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-panel-away.test.mjs src/chrome/panel-away*.test.mjs; bad=$?
node scripts/drop-lab/print.mjs
exit $bad
