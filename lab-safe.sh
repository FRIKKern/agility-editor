R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
npx --no-install tsc -p jsconfig.json || true; node scripts/check.mjs | grep -v '^ok' || true
echo "== moves"; AGILITY_EVIDENCE_DIR=$PWD/evidence node $R scripts/dev-safe-moves.test.mjs | grep -E "^ *not ok|^# |error:|^ *[+-] " | grep -v "Subtest\|Chrome on" || true
echo "== drops"; node $R scripts/dev-drop-where-shown.test.mjs | grep -E "$G" | head -40 || true
echo "== units"; node $R src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/ops/*.test.mjs src/core/gesture/*.test.mjs test/*.test.mjs | grep -E "$G" | grep -v draft-error | head -60 || true
echo "== browser"; node $R scripts/dev-article-order.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-keyboard-move-past.test.mjs judge/browser/m1-feel.test.mjs | grep -E "$G" | head -60 || true
for f in evidence/{refused,refused-said,landed,key-quote}-[24]-*.png; do echo "SHOT $f $(base64 -w 0 $f)"; done
