# LAB, never merge. Enter in a caption and in a button's words, in Chrome. The pictures are in the log.
s=0; mkdir -p shots
sed -i "s/\[390, 'dark'\]/[390, 'light']/" scripts/dev-caption-enter.test.mjs
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap scripts/dev-caption-enter.test.mjs || s=1
for f in shots/*.png; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
exit $s
