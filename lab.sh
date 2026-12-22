npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)|px down|expected:|actual:|^ *[+-] '
export AGILITY_EVIDENCE_DIR=$PWD/evidence
echo "== new"; node $R scripts/dev-drop-where-shown.test.mjs | grep -E "$G" | head -150 || true
echo "== units"; node $R src/canvas/*.test.mjs src/element/*.test.mjs src/core/gesture/*.test.mjs src/geometry/*.test.mjs test/*.test.mjs | grep -E "$G" | head -120 || true
echo "== browser"; node $R scripts/dev-move-drag-rows.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-article-order.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev.test.mjs | grep -E "$G" | head -60 || true
echo "== m2"; node $R scripts/m2-traces.mjs scripts/m2-captures.mjs | grep -E "$G" | head -40 || true
for f in evidence/carried-*.png evidence/landed-*.png; do echo "SHOT $f"; base64 -w 0 $f; echo; done
