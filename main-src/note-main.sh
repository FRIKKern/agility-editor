# LAB, never merge. The new tests of the note's place, on the code before.
rm src/chrome/said-place.js; cp -R main-src/base/. src/
export AGILITY_EVIDENCE_DIR=$PWD/shots NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"; mkdir -p shots
node --test --test-concurrency=1 --test-name-pattern="the note.s place at|a refused save" scripts/dev-note-place.test.mjs
exit 1
