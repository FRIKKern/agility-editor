# LAB, never merge. What was red in the note's tests, and what lies next to it.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 scripts/dev-said-in-use.test.mjs scripts/dev-note-standing.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done; echo SHOTEND
node --test --test-concurrency=2 src/chrome/said-place.test.mjs src/chrome/standalone*.test.mjs scripts/dev-note-sentences.test.mjs || s=1
exit $s
