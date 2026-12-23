export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-picture-drop.test.mjs scripts/dev-picture-drop-new.test.mjs scripts/dev-picture-drop-columns.test.mjs scripts/dev-panel-line-lands.test.mjs; bad=$?
node scripts/drop-lab/visit-drop.mjs
node scripts/drop-lab/print.mjs
exit $bad
