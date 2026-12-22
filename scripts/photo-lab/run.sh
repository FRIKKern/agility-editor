s=0
export AGILITY_PHOTO_CAPTURES=lab-out
export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/photo-lab/tests.txt); do test -f $f && { echo "=== $f"; node --test $f || s=1; }; done
# The new tests against the version in the pull request.
echo "=== RED from here"
for n in picture-jobs picture-page; do cp lab-before/$n.txt src/chrome/$n.js; done
printf "\nexport const TOO_SLOW = 'not there', FAILED = 'not there';\n" >> src/chrome/picture-jobs.js
for f in src/chrome/picture-answers.test.mjs scripts/dev-photo-answers.test.mjs; do echo "=== RED $f"; node --test $f || true; done
exit $s
