# LAB, never merge.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=1 test/part-while-saving.test.mjs src/element/article-*.test.mjs \
  src/element/keyboard*.test.mjs src/element/group-gestures.test.mjs src/element/controller*.test.mjs \
  src/element/bp-agility*.test.mjs src/element/key-note*.test.mjs src/element/undo-said.test.mjs \
  src/element/canvas-input*.test.mjs src/element/edit-hint.test.mjs scripts/dev-keyboard-move-words.test.mjs test/article-*.test.mjs scripts/dev-move-a-part.test.mjs || s=1
node --test scripts/m2-captures.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src
node scripts/check.mjs || s=1
exit $s
