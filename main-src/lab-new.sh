# LAB, never merge.
export AGILITY_PART_SHOTS=shots
s=0
node --test --test-concurrency=2 src/element/article-move-part.test.mjs \
  src/element/article-choose.test.mjs src/element/article-every-key.test.mjs scripts/dev-move-a-part.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
node --test --test-concurrency=2 src/element/article-*.test.mjs src/element/keyboard*.test.mjs \
  src/element/group-gestures.test.mjs src/element/bp-agility*.test.mjs src/element/controller*.test.mjs \
  src/element/canvas-input*.test.mjs src/canvas/pointer*.test.mjs src/canvas/roving*.test.mjs \
  src/canvas/landed*.test.mjs test/article-*.test.mjs scripts/dev-article-order.test.mjs \
  scripts/dev-canvas-roving.test.mjs scripts/dev-keyboard-*.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf shots main-src
node scripts/check.mjs || s=1
exit $s
