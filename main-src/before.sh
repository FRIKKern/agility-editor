# LAB, never merge. The new tests, on the code that was reviewed the second time: each must be red, for its reason.
cp -R main-src/before/src/. src/
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=1 src/chrome/said-answer.test.mjs
node --test --test-concurrency=1 --test-name-pattern="24 px square is whole|middle of a block|z of its own|Shift in the middle|after Retry save too" \
  scripts/dev-chosen-handles.test.mjs scripts/dev-chosen-hold.test.mjs scripts/dev-said-in-use.test.mjs
exit 1
