# Work only, removed before the pull request is ready. `green`: the checks, the tests named in field-text-tests.txt and
# their pictures as text at the end of the log. `red`: the new tests against main's own files.
s=0
mkdir -p look
export AGILITY_EVIDENCE_DIR="$PWD/look"
if [ "$1" = red ]; then
  node scripts/field-text-main.mjs
  node --test test/field-words.test.mjs test/field-words-stop.test.mjs scripts/dev-check-filled.test.mjs scripts/dev-field-words.test.mjs \
    > look/tests.txt 2>&1 || s=1
else
  rm scripts/field-text-main.*
  node scripts/check.mjs > look/check.txt 2>&1 || s=1
  npx --no-install tsc -p jsconfig.json > look/tsc.txt 2>&1 || s=1
  node --test $(cat scripts/field-text-tests.txt) > look/tests.txt 2>&1 || s=1
  grep -vE "^ok|ok$" look/check.txt | tail -20; tail -20 look/tsc.txt
fi
grep -E "^ *not ok|^# (tests|pass|fail)" look/tests.txt
echo LOOK-BEGIN; tar cz look | base64 -w 4000; echo LOOK-END
exit $s
