# Work only, removed before the full run: the checks, the named tests, the new browser test on the code from before,
# and the pictures as text at the end of the log.
s=0; mkdir -p look; export AGILITY_EVIDENCE_DIR="$PWD/look"
node scripts/check.mjs > look/check.txt 2>&1 || s=1
npx --no-install tsc -p jsconfig.json > look/tsc.txt 2>&1 || s=1
node --test --test-reporter=tap scripts/dev-heading-enter.test.mjs src/element/heading-writing.test.mjs \
  src/element/canvas-text-edit.test.mjs src/element/canvas-text-edit-input.test.mjs \
  src/element/canvas-text-edit-keeps.test.mjs src/element/article-writing.test.mjs \
  src/element/continuous-writing.test.mjs src/element/edit-hint.test.mjs src/element/writing-palette.test.mjs \
  scripts/dev-first-visit.test.mjs scripts/dev-keyboard-edit.test.mjs scripts/dev-keyboard-journey.test.mjs \
  scripts/dev-edit-note-words.test.mjs scripts/dev-replace-sample-words.test.mjs scripts/dev-canvas-text-phone.test.mjs \
  > look/tests.txt 2>&1 || s=1
git fetch -q --depth=1 origin ba05afc730f7a2fb20bc5daf416e4d3d8f7b206c && git checkout -q FETCH_HEAD -- src
AGILITY_EVIDENCE_DIR="$PWD/look/before" timeout 240 node --test --test-reporter=tap \
  scripts/dev-heading-enter.test.mjs > look/before.txt 2>&1
grep -vE "^ok" look/check.txt; tail -20 look/tsc.txt
grep -E "^ *not ok|^# (tests|pass|fail)" look/tests.txt; echo BEFORE; grep -E "^ *(not )?ok|^# (pass|fail)" look/before.txt
echo LOOK-BEGIN; tar cz look | base64 -w 4000; echo LOOK-END
exit $s
