# LAB, never merge. The block in the hand, in Chrome: what is measured, a film in the log, and the tests near it.
s=0; mkdir -p shots
export AGILITY_FILM_PHOTO=$PWD/scripts/lab-lake.jpg
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap --test-concurrency=1 scripts/dev-held-block.test.mjs scripts/dev-held-film.test.mjs scripts/dev-held-words.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=3 test/block-handle.test.mjs src/element/group-gestures.test.mjs \
  src/element/bp-agility-pointer.test.mjs src/element/bp-agility-multiselect.test.mjs scripts/dev-chosen-mark.test.mjs \
  scripts/dev-chosen-hold.test.mjs scripts/dev-chosen-handles.test.mjs scripts/dev-block-handle.test.mjs \
  scripts/dev-article-order.test.mjs scripts/dev-drop-where-shown.test.mjs scripts/dev-move-drag-rows.test.mjs \
  scripts/dev-move-a-part.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-picture-drop-edges.test.mjs \
  scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-inspector-reach.test.mjs \
  judge/browser/m1-feel.test.mjs judge/browser/m1-journeys.test.mjs test/held-turns.test.mjs test/held-in-sight.test.mjs || s=1
# Without the mend the test of the words must be red. Its own report isn't printed, so nobody counts it as a fault.
cp src/canvas/held-blocks.js kept.js; sed -i "s/backgroundColor: 'transparent', //" src/canvas/held-blocks.js
if cmp -s kept.js src/canvas/held-blocks.js; then echo "WITHOUT-THE-MEND nothing was taken out"; s=1; fi
if node --test --test-reporter=tap scripts/dev-held-words.test.mjs > without.txt 2>&1; then echo "WITHOUT-THE-MEND green, so the test sees nothing"; s=1
else echo "WITHOUT-THE-MEND red, as it must be:"; grep -E "error:|^ *(not )?ok " without.txt | sed 's/^ *//; s/^not ok/RED/; s/^ok/GREEN/' | head -12; fi
cp kept.js src/canvas/held-blocks.js
# GitHub breaks a line of the log here and there: every picture is printed twice, with the sum it must have.
for f in shots/film-*.jpg; do echo "SUM $(sha256sum "$f" | cut -c1-64) $f"; done
for n in 1 2; do for f in shots/film-*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND; done
exit $s
