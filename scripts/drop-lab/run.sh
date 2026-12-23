export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out keep
for n in sheet-room low pinned-row; do cp src/chrome/inspector-$n.js keep/$n; done
echo "== WITH THE MEND"
node --test --test-reporter=tap --test-concurrency=1 scripts/dev-form-stays.test.mjs; bad=$?
echo "== WITH THE CODE THE READER HAD"
cp lab-before/sheet-room-read.txt src/chrome/inspector-sheet-room.js
node --test --test-reporter=tap --test-concurrency=1 scripts/dev-form-stays.test.mjs
echo "== WITH THE CODE BEFORE BOTH MENDS"
for n in sheet-room low pinned-row; do cp lab-before/$n-old.txt src/chrome/inspector-$n.js; done
node --test --test-reporter=tap --test-concurrency=1 scripts/dev-form-stays.test.mjs
for n in sheet-room low pinned-row; do cp keep/$n src/chrome/inspector-$n.js; done
exit $bad
