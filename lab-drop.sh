. ./lab-run.sh; set +e
git fetch -q --depth 1 origin d0fd901e688f269feac7917b301bb925ce56e3ab; git worktree add -q --detach /tmp/drop d0fd901e688f269feac7917b301bb925ce56e3ab; git fetch -q --depth 1 origin bbd776b951a76b023fb62b08febe2b7768051e0c; cp -r node_modules /tmp/drop/; cd /tmp/drop
G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
say types . npx --no-install tsc -p jsconfig.json; say checks '^check|FAIL' node scripts/check.mjs
D=$PWD; git worktree add -q --detach /tmp/dropold bbd776b951a76b023fb62b08febe2b7768051e0c; cp -r node_modules /tmp/dropold/; cp src/canvas/once-a-frame.test.mjs src/canvas/pointer.test.mjs /tmp/dropold/src/canvas/; cd /tmp/dropold; red 'once a frame' 2 src/canvas/once-a-frame.test.mjs src/canvas/pointer.test.mjs; cd $D
say drops "$G" node --test --test-reporter=tap scripts/dev-drop-where-shown.test.mjs
units src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/ops/*.test.mjs src/core/gesture/*.test.mjs src/geometry/*.test.mjs test/*.test.mjs
say browser "$G" node --test --test-reporter=tap scripts/dev-move-drag-rows.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-article-order.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev.test.mjs judge/browser/m1-feel.test.mjs
done_
