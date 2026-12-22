s=0
export AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/photo-lab/tests.txt); do test -f $f && { echo "=== $f"; node --test $f || s=1; }; done
node test-support/photo-lab.mjs || s=1
node scripts/photo-lab/print.mjs
# The new tests against the code that was reviewed: each must fail. The new files stay, so the tests load.
echo "=== RED from here"
(cd lab-old && find . -name '*.txt') | while read f; do cp "lab-old/$f" "src/${f%.txt}"; done
printf "export * from './picture-file.js';\n" > src/model/picture-bytes-old.js
sed -i "s#'../src/model/picture-bytes.js'#'../src/model/picture-file.js'#" test/picture-file.test.mjs
printf "\nexport const tooManyPixels = () => 'not there';\n" >> src/chrome/image-file.js
for f in test/picture-file.test.mjs src/chrome/picture-jobs.test.mjs src/chrome/picture-words.test.mjs scripts/dev-photo-meanwhile.test.mjs; do echo "=== RED $f"; node --test $f || true; done
exit $s
