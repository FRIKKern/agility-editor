# LAB, never merge. The block in the hand, in Chrome: what is measured, a film in the log, and the tests near it.
s=0; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap --test-concurrency=1 scripts/dev-held-block.test.mjs scripts/dev-held-film.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=3 test/block-handle.test.mjs src/element/group-gestures.test.mjs \
  src/element/article-flow.test.mjs src/element/article-choose.test.mjs src/element/article-lift.test.mjs \
  src/element/drop-said.test.mjs src/element/move-says-both.test.mjs src/element/row-moves.test.mjs \
  src/element/bp-agility-pointer.test.mjs src/element/bp-agility-multiselect.test.mjs scripts/dev-chosen-mark.test.mjs \
  scripts/dev-chosen-hold.test.mjs scripts/dev-block-handle.test.mjs scripts/dev-article-order.test.mjs \
  scripts/dev-drop-where-shown.test.mjs scripts/dev-move-drag-rows.test.mjs || s=1
for f in shots/film-*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
exit $s
