# LAB, never merge. The mended tests, on the code that was reviewed: each must be red, for its reason.
cp -R main-src/before/src/. src/
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=1 --test-name-pattern="covered can be|just dropped|something in it is wrong|a Space lift|a finger gets" \
  scripts/dev-said-in-use.test.mjs scripts/dev-chosen-hold.test.mjs scripts/dev-chosen-mark.test.mjs
exit 1
