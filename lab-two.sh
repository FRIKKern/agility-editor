. ./lab-run.sh; set +e
say moves '^ *not ok|^# (pass|fail)|error:|^ *[+-] ' node --test --test-reporter=tap scripts/dev-safe-moves.test.mjs
say keys '^ *not ok|error:|^# (pass|fail|[0-9]+ sentences|[a-z]+ (beside|below) )|expected:|actual:|^ *[+-] ' node --test --test-reporter=tap scripts/dev-keyboard-move-words.test.mjs scripts/dev-keyboard-move-past.test.mjs scripts/dev-keyboard-move-top.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-move-says-both.test.mjs
done_
