#!/bin/sh
# Lab only, never merged: Check page's answer, the journeys beside it, the checks and the types.
s=0
mkdir -p evidence
run() { node --test --test-reporter=tap --test-concurrency=1 $1 || s=1; }
if [ "$1" = beside ]; then
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
run "scripts/dev-check-says-result.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-publish-focus.test.mjs
  scripts/dev-publish-next-in-view.test.mjs scripts/dev-link-header-layout.test.mjs
  src/chrome/check-skip.test.mjs src/chrome/first-visit-proof.test.mjs src/chrome/standalone-*.test.mjs src/element/key-note*.test.mjs"
else
AGILITY_EVIDENCE_DIR=evidence run scripts/dev-check-done.test.mjs
echo "MAIN: the same test on main's own files, red as it should be"
git fetch -q --depth=1 origin ec78c44b541775ebc03f8411f3338a49b423fd54
for f in src/chrome/standalone-shell.js src/chrome/standalone-proof.js src/element/standalone-leave.js; do
  git show FETCH_HEAD:$f > $f
done
node --test --test-reporter=tap --test-concurrency=1 --test-name-pattern='1440' scripts/dev-check-done.test.mjs
fi
exit $s
