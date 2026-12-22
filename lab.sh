B=ba05afc730f7a2fb20bc5daf416e4d3d8f7b206c; git fetch -q --depth 1 origin $B; git worktree add -q --detach /tmp/before $B; cp -r node_modules /tmp/before/
cp drops-lab.test.mjs scripts/; cp drops-lab.test.mjs /tmp/before/scripts/; cp test-support/drops.mjs /tmp/before/test-support/
R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)|px down|expected:|actual:|^ *[+-] '
for d in /tmp/before; do echo "== TABLE $d"; (cd $d && node $R scripts/drops-lab.test.mjs | grep -E 'DROP|not ok|error:') || true; done; rm scripts/drops-lab.test.mjs
npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
export AGILITY_EVIDENCE_DIR=$PWD/evidence
echo "== new"; node $R scripts/dev-drop-where-shown.test.mjs | grep -E "$G" | head -150 || true
cp speed.test.mjs scripts/; node $R scripts/speed.test.mjs | grep -E "SPEED|not ok|error:" || true; cp speed.test.mjs /tmp/before/scripts/; (cd /tmp/before && node $R scripts/speed.test.mjs | grep -E "SPEED|not ok|error:" | sed "s/^/before /") || true
echo "== red on before"; mkdir -p /tmp/before/evidence; cp test-support/drops.mjs /tmp/before/test-support/; cp scripts/dev-drop-where-shown.test.mjs /tmp/before/scripts/; (cd /tmp/before && AGILITY_EVIDENCE_DIR= node $R scripts/dev-drop-where-shown.test.mjs | grep -E '^not ok|^# (pass|fail)') || true
echo "== units"; node $R src/canvas/*.test.mjs src/element/*.test.mjs src/core/gesture/*.test.mjs src/geometry/*.test.mjs test/*.test.mjs | grep -E "$G" | grep -v draft-error | head -120 || true
echo "== browser"; node $R scripts/dev-move-drag-rows.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-article-order.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev.test.mjs | grep -E "$G" | head -60 || true
echo "== m2"; node $R scripts/m2-traces.mjs scripts/m2-captures.mjs | grep -E "$G" | head -40 || true
for f in evidence/carried-*.png evidence/landed-*.png; do echo "SHOT $f $(base64 -w 0 $f)"; done
