# LAB, never merge.
s=0
export AGILITY_BOTH_SHOTS=shots NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=1 src/element/move-says-both.test.mjs scripts/dev-move-says-both.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
node --test --test-concurrency=1 src/element/article-*.test.mjs src/element/key-note*.test.mjs \
  src/element/keyboard*.test.mjs src/element/undo-said.test.mjs src/element/commit.test.mjs \
  src/element/field-step.test.mjs src/element/group-gestures.test.mjs src/element/bp-agility*.test.mjs \
  src/canvas/pointer.test.mjs src/element/controller*.test.mjs src/element/canvas-input*.test.mjs test/part-while-saving.test.mjs test/steps-while-saving.test.mjs \
  scripts/dev-article-order.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-first-visit.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src shots
node scripts/check.mjs || s=1
exit $s
