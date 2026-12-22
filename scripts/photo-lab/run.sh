s=0
export AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/photo-lab/tests.txt); do test -f $f && { echo "=== $f"; node --test $f || s=1; }; done
node scripts/photo-lab/print.mjs
# The new tests against the version before: each must fail. The new file stays, so the tests load.
echo "=== RED, the wait only"
cp src/chrome/picture-jobs.js keep.js; cp lab-wait/picture-jobs.txt src/chrome/picture-jobs.js
node --test src/chrome/picture-page.test.mjs || true
cp keep.js src/chrome/picture-jobs.js
echo "=== RED from here"
(cd lab-old && find . -name '*.txt') | while read f; do cp "lab-old/$f" "src/${f%.txt}"; done
printf "\nexport const READY = 'not there';\n" >> src/chrome/picture-jobs.js
for f in src/chrome/picture-page.test.mjs scripts/dev-photo-replaced.test.mjs; do echo "=== RED $f"; node --test $f || true; done
exit $s
