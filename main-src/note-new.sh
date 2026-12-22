# LAB, never merge.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 scripts/dev-note-place.test.mjs scripts/dev-note-sentences.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
node --test --test-concurrency=2 src/element/key-note*.test.mjs src/element/keyboard-said.test.mjs \
  src/element/undo-said.test.mjs src/element/edit-hint.test.mjs src/element/article-*.test.mjs \
  src/element/move-says-both.test.mjs src/element/heading-writing.test.mjs src/element/delete-block.test.mjs \
  src/element/bp-agility*.test.mjs src/element/palette*.test.mjs src/chrome/bar*.test.mjs src/chrome/viewport*.test.mjs \
  test/part-while-saving.test.mjs test/note-sentences.test.mjs test/article-parity.test.mjs \
  test/block-outline-contrast.test.mjs test/reader-*.test.mjs src/chrome/said-place.test.mjs src/chrome/standalone*.test.mjs \
  src/chrome/empty-page-held.test.mjs src/element/standalone*.test.mjs scripts/lib/inset-section.test.mjs \
  src/chrome/block-inspector*.test.mjs || s=1
node --test --test-concurrency=2 scripts/dev-{add-field-back,bar-undo-reach,beside-block-moves,delete-block}.test.mjs \
  scripts/dev-{edit-note-words,first-visit,focus-scroll,heading-enter,keyboard-move-past}.test.mjs \
  scripts/dev-{keyboard-move-top,keyboard-move-words,keyboard-resize-undo,move-a-part,move-says-both}.test.mjs \
  scripts/dev-{palette-said,proof-quiet-edit,top-block-moves,viewport,canvas-roving}.test.mjs || s=1
node --test --test-concurrency=2 scripts/dev-{conflict-phone,save-conflict,undo-note,reset-undo,history-reload-undo}.test.mjs \
  scripts/dev-{inspector-save-fails,save-leave,draft-size,photo-replaced,reset-block-focus}.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src shots
node scripts/check.mjs || s=1
exit $s
