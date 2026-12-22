# LAB, never merge. The tests of what the reviews found, on the code that was reviewed: each must be red, for its reason.
cp -R main-src/before/src/. src/
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS" AGILITY_EVIDENCE_DIR=$PWD/shots; mkdir -p shots
node --test --test-concurrency=1 scripts/dev-said-in-use.test.mjs scripts/dev-chosen-hold.test.mjs
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done; echo SHOTEND
exit 1
