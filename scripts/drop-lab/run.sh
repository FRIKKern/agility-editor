s=0
export NODE_OPTIONS=--max-old-space-size=2048 AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
cp -R src keep-src
echo "=== RED find 2: main before both halves"
for n in jobs words; do cp lab-before/picture-$n.txt src/chrome/picture-$n.js; done
cp lab-before/half-image-file.txt src/chrome/image-file.js
cp lab-before/block-inspector-image.txt src/chrome/block-inspector-image.js
node --test scripts/drop-lab-press.test.mjs || true
echo "=== RED 5 and 9: the first half only"
cp -R keep-src/. src/
cp lab-before/half-image-file.txt src/chrome/image-file.js
cp lab-before/half-picture-jobs.txt src/chrome/picture-jobs.js
cp lab-before/half-patch-block.txt src/ops/patch-block.js
cp lab-before/half-picture-file.txt src/model/picture-file.js
node --test scripts/dev-photo-itself.test.mjs || true
cp -R keep-src/. src/
echo "=== GREEN from here"
node --test scripts/drop-lab-press.test.mjs || s=1
for f in $(cat scripts/drop-lab/tests.txt); do echo "=== $f"; node --test $f || s=1; done
exit $s
