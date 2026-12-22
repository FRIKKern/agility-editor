. ./lab-run.sh; set +e
say drops '^ *not ok|error:|^# (pass|fail|[0-9]+ sentences|[a-z]+ (beside|below) )|expected:|actual:|^ *[+-] ' node --test --test-reporter=tap scripts/dev-drop-where-shown.test.mjs
say sentences '^ *not ok|error:|^# (pass|fail|[0-9]+ sentences|[a-z]+ (beside|below) )|expected:|actual:|^ *[+-] ' node --test --test-reporter=tap scripts/dev-note-sentences.test.mjs
done_
