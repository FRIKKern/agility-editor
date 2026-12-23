# LAB, never merge. The handle and the caret in Chrome. The pictures are in the log.
s=0; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap --test-concurrency=2 scripts/dev-block-handle.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
exit $s
