# LAB, never merge. The block in the hand, in Chrome: what is measured, a film in the log, and the tests near it.
s=0; mkdir -p shots
export AGILITY_FILM_PHOTO=$PWD/scripts/lab-lake.jpg
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap --test-concurrency=1 scripts/dev-held-block.test.mjs scripts/dev-held-film.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=3 test/block-handle.test.mjs src/element/group-gestures.test.mjs \
  src/element/bp-agility-pointer.test.mjs src/element/bp-agility-multiselect.test.mjs scripts/dev-chosen-mark.test.mjs \
  scripts/dev-chosen-hold.test.mjs scripts/dev-chosen-handles.test.mjs scripts/dev-block-handle.test.mjs \
  scripts/dev-article-order.test.mjs scripts/dev-drop-where-shown.test.mjs scripts/dev-move-drag-rows.test.mjs \
  scripts/dev-move-a-part.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-picture-drop-edges.test.mjs \
  scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-inspector-reach.test.mjs \
  judge/browser/m1-feel.test.mjs judge/browser/m1-journeys.test.mjs test/held-turns.test.mjs test/held-in-sight.test.mjs || s=1
for f in shots/film-*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
exit $s
