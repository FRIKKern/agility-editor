. ./lab-run.sh; set +e
G='^ *not ok|error:|^# (pass|fail)|expected:|actual:|^ *[+-] '
say types . npx --no-install tsc -p jsconfig.json; say checks '^check|FAIL' node scripts/check.mjs
export AGILITY_EVIDENCE_DIR=$PWD/evidence
say moves '^ *not ok|^# (pass|fail|title|quote|button|c[0-9]|a copy)|error:|^ *[+-] ' node --test --test-reporter=tap scripts/dev-safe-moves.test.mjs
unset AGILITY_EVIDENCE_DIR
say drops "$G" node --test --test-reporter=tap scripts/dev-drop-where-shown.test.mjs
units src/canvas/*.test.mjs src/element/*.test.mjs src/chrome/*.test.mjs src/ops/*.test.mjs src/core/gesture/*.test.mjs test/*.test.mjs
say browser "$G" node --test --test-reporter=tap scripts/dev-article-order.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-keyboard-move-past.test.mjs scripts/dev-keyboard-move-top.test.mjs scripts/dev-layout-landed.test.mjs judge/browser/m1-feel.test.mjs
for f in evidence/{refused,refused-said,landed,key-quote}-[24]-*.png; do echo "SHOT $f $(base64 -w 0 $f)"; done
done_
