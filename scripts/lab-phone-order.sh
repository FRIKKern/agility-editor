# LAB, never merge. One width of the way back in Chrome, and its pictures in the log.
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
s=0; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-concurrency=1 --test-name-pattern="^$1" scripts/dev-phone-order.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
exit $s
