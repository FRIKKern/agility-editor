# LAB, never merge.
export AGILITY_PART_SHOTS=shots
s=0
echo "ON THE REVIEWED VERSION"
for f in article-keys choose-blocks keyboard; do cp main-src/prev-$f.js src/element/$f.js; done
node --test src/element/article-choose.test.mjs src/element/article-every-key.test.mjs || s=1
echo "ON MAIN"
for f in article-flow article-order frames pointer roving; do cp main-src/$f.js src/canvas/$f.js; done
cp main-src/article-keys.js main-src/keyboard.js src/element/
rm src/canvas/article-said.js src/element/choose-blocks.js
node --test scripts/dev-move-a-part.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
exit $s
