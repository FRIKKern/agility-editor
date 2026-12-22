git fetch -q --depth 1 origin 53aa9ef861b339db8cbf9fa46baed8687bf3eaef; git worktree add -q --detach /tmp/drop 53aa9ef861b339db8cbf9fa46baed8687bf3eaef; cp -r node_modules /tmp/drop/; cd /tmp/drop
R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
npx --no-install tsc -p jsconfig.json || true; node scripts/check.mjs | grep -v '^ok' || true
echo "== drops"; node $R scripts/dev-drop-where-shown.test.mjs | grep -E "$G" | head -80 || true
echo "== units"; node $R src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/ops/*.test.mjs src/core/gesture/*.test.mjs src/geometry/*.test.mjs test/*.test.mjs | grep -E "$G" | grep -v draft-error | head -60 || true
echo "== browser"; node $R scripts/dev-move-drag-rows.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-article-order.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev.test.mjs judge/browser/m1-feel.test.mjs | grep -E "$G" | head -60 || true
