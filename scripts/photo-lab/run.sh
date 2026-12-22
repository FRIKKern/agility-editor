s=0
export AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/photo-lab/tests.txt); do test -f $f && { echo "=== $f"; node --test $f || s=1; }; done
node test-support/photo-lab.mjs || s=1
node scripts/photo-lab/print.mjs
exit $s
