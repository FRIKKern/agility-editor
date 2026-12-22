# LAB, never merge.
cp -R main-src/base/. src/
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=1 src/element/move-says-both.test.mjs
exit 1
