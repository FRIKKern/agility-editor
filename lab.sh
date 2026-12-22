M=152f22dc96273adb4037e19e575e18acf36eed93; git fetch -q --depth 1 origin $M; git worktree add -q --detach /tmp/before $M; cp -r node_modules /tmp/before/
R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
cp lat.test.mjs /tmp/before/scripts/; cp lat.test.mjs speed.test.mjs scripts/
for i in 1 2 3 4 5 6 7 8 9 10; do (cd /tmp/before && node $R scripts/lat.test.mjs | grep -E 'LAT|not ok|error:' | sed 's/^/before /'); node $R scripts/lat.test.mjs | grep -E 'LAT|not ok|error:' | sed 's/^/new /'; done || true
node $R scripts/speed.test.mjs | grep -E "SPEED|not ok|error:" || true; rm scripts/lat.test.mjs scripts/speed.test.mjs
npx --no-install tsc -p jsconfig.json || true; node scripts/check.mjs | grep -v '^ok' || true
export AGILITY_EVIDENCE_DIR=$PWD/evidence
echo "== new"; node $R scripts/dev-drop-where-shown.test.mjs | grep -E "$G" | head -80 || true
echo "== units"; node $R src/canvas/*.test.mjs src/element/*.test.mjs src/core/gesture/*.test.mjs src/geometry/*.test.mjs test/*.test.mjs | grep -E "$G" | grep -v draft-error | head -60 || true
echo "== browser"; node $R scripts/dev-move-drag-rows.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-article-order.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev.test.mjs judge/browser/m1-feel.test.mjs | grep -E "$G" | head -60 || true
echo "== m2"; node $R scripts/m2-traces.mjs scripts/m2-captures.mjs | grep -E "$G" | head -40 || true
