# LAB, never merge. The tests of the mark, and those that read what it changes.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
mkdir -p shots; AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 scripts/dev-chosen-mark.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done; echo SHOTEND
node --test --test-concurrency=2 src/canvas/*.test.mjs src/element/bp-agility*.test.mjs src/element/canvas-input*.test.mjs \
  src/chrome/block-inspector*.test.mjs src/chrome/strip*.test.mjs test/article-parity.test.mjs \
  test/block-outline-contrast.test.mjs test/canvas-*.test.mjs test/no-colour.test.mjs test/reader-*.test.mjs \
  scripts/lib/inset-section.test.mjs || s=1
node --test --test-concurrency=2 scripts/dev-{keyboard-edit,place-fields,move-drag-rows,beside-block-moves}.test.mjs \
  scripts/dev-{list-room,canvas-roving,article-order,tall-block-top,top-block-moves,focus-scroll}.test.mjs \
  scripts/dev-{keyboard-move-past,keyboard-resize-undo,live-layout,first-visit,delete-block}.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src scripts/dev-calm-shots.test.mjs shots
node scripts/check.mjs || s=1
exit $s
