s=0
export NODE_OPTIONS=--max-old-space-size=2048 AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
echo "=== RED: before the change"
for n in picture-jobs picture-words block-inspector-image; do cp src/chrome/$n.js keep-$n.txt; cp lab-before/$n.txt src/chrome/$n.js; done
node --test scripts/dev-photo-late.test.mjs || true
for n in picture-jobs picture-words block-inspector-image; do mv keep-$n.txt src/chrome/$n.js; done
echo "=== GREEN from here"
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/drop-lab/tests.txt); do echo "=== $f"; node --test $f || s=1; done
exit $s
