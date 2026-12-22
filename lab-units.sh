. ./lab-run.sh; set +e
G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
units src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/ops/*.test.mjs src/core/gesture/*.test.mjs test/*.test.mjs
say browser "$G" node --test --test-reporter=tap scripts/dev-article-order.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-keyboard-move-past.test.mjs scripts/dev-keyboard-move-top.test.mjs scripts/dev-layout-landed.test.mjs judge/browser/m1-feel.test.mjs
done_
