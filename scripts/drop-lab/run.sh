export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
F=src/chrome/inspector-sheet-room.js
echo "== WITH THE MEND"
node --test --test-reporter=tap scripts/dev-panel-page-end.test.mjs
cp $F lab-out/kept.txt; cp lab-before/sheet-room-old.txt $F
echo "== WITH THE OLD FILE"
node --test --test-reporter=tap scripts/dev-panel-page-end.test.mjs
cp lab-out/kept.txt $F; rm lab-out/kept.txt
echo "== 24 ROUNDS WITH THE MEND"
git diff --stat -- $F
node scripts/drop-lab/visit-form-again.mjs
