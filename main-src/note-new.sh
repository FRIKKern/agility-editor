# LAB, never merge. The note's own tests, and what lies next to them.
s=0
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 scripts/dev-said-in-use.test.mjs scripts/dev-note-standing.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done; echo SHOTEND
node --test --test-concurrency=2 src/chrome/said-*.test.mjs src/chrome/standalone*.test.mjs src/chrome/picture-*.test.mjs \
  src/element/key-note*.test.mjs src/element/article-*.test.mjs test/sdk-*.test.mjs test/undo-storage-note.test.mjs || s=1
node --test --test-concurrency=2 scripts/dev-{undo-note,reset-undo,save-conflict,photo-replaced}.test.mjs || s=1
exit $s
