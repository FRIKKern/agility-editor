# Work only, removed before the pull request is ready: the checks, the tests named in new-block-typing-tests.txt, and
# their pictures as text at the end of the log.
s=0
mkdir -p look
export AGILITY_EVIDENCE_DIR="$PWD/look"
node scripts/check.mjs > look/check.txt 2>&1 || s=1
npx --no-install tsc -p jsconfig.json > look/tsc.txt 2>&1 || s=1
node --test --test-reporter=tap $(cat scripts/new-block-typing-tests.txt) > look/tests.txt 2>&1 || s=1
# The same slow server on main's code, which must be red.
git fetch -q --depth=1 origin main && git checkout -q FETCH_HEAD -- src
timeout 240 node --test --test-reporter=tap scripts/dev-new-block-slow-server.test.mjs > look/main.txt 2>&1
grep -vE "^ok|ok$" look/check.txt | tail -20; tail -20 look/tsc.txt
grep -E "^ *not ok|^# (tests|pass|fail)" look/tests.txt
echo LOOK-BEGIN; tar cz look | base64 -w 4000; echo LOOK-END
exit $s
