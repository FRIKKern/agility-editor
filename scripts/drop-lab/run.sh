export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out keep
echo "== WITH THE MEND"
node --test --test-reporter=tap scripts/dev-form-stays.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev.test.mjs scripts/dev-form-questions.test.mjs scripts/dev-panel-line-low.test.mjs; bad=$?
echo "== WITH THE OLD FILES"
for n in sheet-room low pinned-row; do cp src/chrome/inspector-$n.js keep/$n; cp lab-before/$n-old.txt src/chrome/inspector-$n.js; done
node --test --test-reporter=tap scripts/dev-form-stays.test.mjs
for n in sheet-room low pinned-row; do cp keep/$n src/chrome/inspector-$n.js; done
echo "== 24 ROUNDS WITH THE MEND"
node scripts/drop-lab/visit-m1.mjs
exit $bad
