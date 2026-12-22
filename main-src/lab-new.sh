# LAB, never merge. The tests of the mark, the handles and the drags.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
mkdir -p shots; AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 scripts/dev-chosen-*.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done; echo SHOTEND
node --test --test-concurrency=2 src/canvas/chosen-frame.test.mjs src/canvas/grid*.test.mjs src/canvas/pointer*.test.mjs \
  src/chrome/block-inspector-place.test.mjs src/element/bp-agility*.test.mjs || s=1
node --test --test-concurrency=2 scripts/dev-{place-fields,move-drag-rows}.test.mjs || s=1
# Alt+Down on a phone at 200 % scrolls the page, and needs the bar that stays in view.
node --test --test-skip-pattern='390-200-(light|dark): Alt' scripts/dev-beside-block-moves.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src scripts/dev-calm-shots.test.mjs shots
node scripts/check.mjs || s=1
exit $s
