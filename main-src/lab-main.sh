# LAB, never merge.
cp -R main-src/base/. src/
export AGILITY_BOTH_SHOTS=shots NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=1 src/element/move-says-both.test.mjs scripts/dev-move-says-both.test.mjs
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
exit 1
