# LAB, never merge.
export AGILITY_PART_SHOTS=shots
s=0
for f in article-flow article-order frames pointer roving; do cp main-src/$f.js src/canvas/$f.js; done
cp main-src/article-keys.js main-src/keyboard.js src/element/
rm src/canvas/article-said.js src/element/choose-blocks.js
node --test --test-concurrency=2 src/element/article-move-part.test.mjs \
  src/element/article-choose.test.mjs scripts/dev-move-a-part.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
exit $s
