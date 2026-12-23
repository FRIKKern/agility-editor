# LAB, never merge. One width of the way back in Chrome, its pictures in the log, and the browser tests that see the note and View.
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
s=0; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 --test-name-pattern="^$1" scripts/dev-phone-order.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
[ "$1" = "390 px" ] && { node --test --test-concurrency=1 scripts/dev-note-sentences.test.mjs scripts/dev-view-still.test.mjs || s=1; }
[ "$1" = "1440 px" ] && { node --test --test-concurrency=1 scripts/dev-moves-true.test.mjs scripts/dev-article-order.test.mjs scripts/dev-move-says-both.test.mjs || s=1; }
exit $s
