# LAB, never merge. What was red, and what reads the note. A scrolled page is tested where the bar stays in view.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
node --test --test-concurrency=2 scripts/dev-note-{sentences,standing}.test.mjs scripts/dev-tap-outside.test.mjs \
  scripts/dev-{save-conflict,conflict-phone,undo-note,reset-undo,edit-note-words,first-visit}.test.mjs || s=1
node --test --test-concurrency=2 src/element/key-note*.test.mjs src/element/keyboard-said.test.mjs \
  src/element/undo-said.test.mjs src/element/edit-hint.test.mjs src/element/article-*.test.mjs \
  src/element/move-says-both.test.mjs src/element/heading-writing.test.mjs src/element/delete-block.test.mjs \
  src/chrome/said-place.test.mjs src/chrome/standalone*.test.mjs src/chrome/block-inspector*.test.mjs \
  test/part-while-saving.test.mjs test/note-sentences.test.mjs test/article-parity.test.mjs \
  test/reader-*.test.mjs scripts/lib/inset-section.test.mjs scripts/lib/chrome.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src
node scripts/check.mjs || s=1
exit $s
