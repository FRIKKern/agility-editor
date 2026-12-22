. ./lab-run.sh; set +e
git fetch -q --depth 1 origin bbd776b951a76b023fb62b08febe2b7768051e0c; git worktree add -q --detach /tmp/drop bbd776b951a76b023fb62b08febe2b7768051e0c; cp -r node_modules /tmp/drop/; cd /tmp/drop
G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
say types . npx --no-install tsc -p jsconfig.json; say checks '^check|FAIL' node scripts/check.mjs
say drops "$G" node --test --test-reporter=tap scripts/dev-drop-where-shown.test.mjs
units src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/ops/*.test.mjs src/core/gesture/*.test.mjs src/geometry/*.test.mjs test/*.test.mjs
say browser "$G" node --test --test-reporter=tap scripts/dev-move-drag-rows.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-article-order.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev.test.mjs judge/browser/m1-feel.test.mjs
done_
