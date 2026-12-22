H=e619d5190fab5dbaacbfdb1ed18e4b416c7539bd; git fetch -q --depth 1 origin $H; git worktree add -q --detach /tmp/before $H; cp -r node_modules /tmp/before/
cp test-support/drops.mjs test-support/columns-page.mjs /tmp/before/test-support/; cp scripts/dev-safe-moves.test.mjs /tmp/before/scripts/; cp src/element/row-moves.test.mjs /tmp/before/src/element/
R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
echo "== before"; (cd /tmp/before && node $R scripts/dev-safe-moves.test.mjs | grep -E "^ *not ok|^# |error:" | grep -v "Subtest\|Chrome on") || true
export AGILITY_EVIDENCE_DIR=$PWD/evidence
echo "== new"; node $R scripts/dev-safe-moves.test.mjs | grep -E "^ *not ok|^# |error:|^ *[+-] " | grep -v "Subtest\|Chrome on" || true
npx --no-install tsc -p jsconfig.json || true; node scripts/check.mjs | grep -v '^ok' || true
echo "== drops"; AGILITY_EVIDENCE_DIR= node $R scripts/dev-drop-where-shown.test.mjs | grep -E "$G" | head -40 || true
echo "== units"; node $R src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/core/gesture/*.test.mjs test/*.test.mjs | grep -E "$G" | grep -v draft-error | head -60 || true
echo "== browser"; node $R scripts/dev-article-order.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-keyboard-move-past.test.mjs judge/browser/m1-feel.test.mjs | grep -E "$G" | head -60 || true
for f in evidence/{carried,landed,key-quote,key-c1p}-[23]-*.png; do echo "SHOT $f $(base64 -w 0 $f)"; done
