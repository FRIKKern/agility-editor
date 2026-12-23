# LAB, never merge. The size in the hand: checks and types, what is measured in Chrome, a film in the log, and the tests near it.
s=0; mkdir -p shots
export AGILITY_FILM_PHOTO=$PWD/scripts/lab-lake.jpg
node scripts/check.mjs 2>&1 | grep -v "^ok" ; node node_modules/typescript/bin/tsc -p jsconfig.json | head -30
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap --test-concurrency=1 scripts/dev-held-size.test.mjs scripts/dev-held-block.test.mjs scripts/dev-held-film.test.mjs scripts/dev-held-words.test.mjs scripts/dev-held-panel.test.mjs scripts/dev-held-idle.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=3 test/held-size.test.mjs test/held-turns.test.mjs test/held-in-sight.test.mjs \
  src/canvas/pointer.test.mjs src/element/drop-said.test.mjs src/element/article-halves.test.mjs src/element/article-flow.test.mjs \
  src/element/bp-agility-edge.test.mjs src/chrome/panel-away-drag.test.mjs src/chrome/press-stays.test.mjs \
  src/chrome/block-inspector-place.test.mjs test/block-handle.test.mjs src/element/group-gestures.test.mjs \
  src/element/bp-agility-pointer.test.mjs src/element/bp-agility-multiselect.test.mjs scripts/dev-chosen-mark.test.mjs \
  scripts/dev-chosen-hold.test.mjs scripts/dev-chosen-handles.test.mjs scripts/dev-block-handle.test.mjs \
  scripts/dev-article-order.test.mjs scripts/dev-drop-where-shown.test.mjs scripts/dev-move-drag-rows.test.mjs \
  scripts/dev-place-fields.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-columns-air.test.mjs \
  scripts/dev-live-layout.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-viewport.test.mjs \
  judge/browser/m1-feel.test.mjs judge/browser/m1-journeys.test.mjs judge/browser/m1-stress.test.mjs || s=1
# On a machine that is loaded, what doesn't go by the clock must hold too.
for i in 1 2 3 4 5 6; do (while :; do :; done) & done
node --test --test-reporter=tap --test-concurrency=1 scripts/dev-held-idle.test.mjs scripts/dev-held-block.test.mjs scripts/dev-held-words.test.mjs scripts/dev-held-size.test.mjs > loaded.txt 2>&1 || s=1
kill $(jobs -p) 2>/dev/null; sed 's/^/LOADED /' loaded.txt
for f in shots/film-*.jpg; do echo "SUM $(sha256sum "$f" | cut -c1-64) $f"; done
for n in 1 2; do for f in shots/film-*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND; done
exit $s
