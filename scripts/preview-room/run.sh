# Lab only, on a throwaway CI runner. The Terminal press after Email on fresh pages, then named tests.
s=0
mkdir -p lab-out/before lab-out/after "$RUNNER_TEMP/keep"
cp -r src/chrome "$RUNNER_TEMP/keep/"
fresh() { PRESS=$1 node --test scripts/preview-room/lab/fresh.mjs 2>&1 | grep -E 'FRESH|MISSED|error:'; }
cp scripts/preview-room/main/src/chrome/*.js src/chrome/; echo "FRESH on main's files"; fresh old
cp "$RUNNER_TEMP"/keep/chrome/*.js src/chrome/; echo "FRESH on the change"; fresh old; fresh old; fresh new; fresh new
mv scripts/preview-room/main scripts/preview-room/lab "$RUNNER_TEMP/"
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
exit $s
