# LAB, never merge. One click and the handle in Chrome. The pictures are in the log.
s=0; mkdir -p shots
AGILITY_EVIDENCE_DIR=$PWD/shots node --test --test-reporter=tap --test-concurrency=2 \
  scripts/dev-one-click.test.mjs scripts/dev-block-handle.test.mjs || s=1
node --test --test-reporter=tap --test-concurrency=3 \
  scripts/dev-chosen-mark.test.mjs scripts/dev-chosen-handles.test.mjs scripts/dev-writing-page.test.mjs \
  scripts/dev-new-page.test.mjs scripts/m2-captures.mjs judge/browser/m1-journeys.test.mjs \
  test/one-click-letters.test.mjs test/every-letter.test.mjs || s=1
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
exit $s
