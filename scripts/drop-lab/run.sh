s=0
export NODE_OPTIONS=--max-old-space-size=2048 AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/drop-lab/tests.txt); do echo "=== $f"; node --test $f || s=1; done
node scripts/drop-lab/print.mjs
echo "=== RED: the version that was reviewed"
cp lab-before/picture-drop.txt src/element/picture-drop.js
node --test scripts/dev-picture-drop-edges.test.mjs || true
exit $s
