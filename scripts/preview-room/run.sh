# Lab only, on a throwaway CI runner. Whether the Terminal press after Email misses, on main's files and on the change;
# then named tests.
s=0
mkdir -p lab-out/before lab-out/after "$RUNNER_TEMP/keep"
cp -r src/chrome "$RUNNER_TEMP/keep/"
cp test-support/heading-anchor-removed.mjs "$RUNNER_TEMP/keep/"
T=scripts/dev-heading-anchor-removed-1280-light.test.mjs
cp scripts/preview-room/lab/removed-loop.mjs test-support/heading-anchor-removed.mjs
for i in 1 2; do
  cp scripts/preview-room/main/src/chrome/*.js src/chrome/; echo "LOOP on main $i"
  node --test $T 2>&1 | grep -E 'LOOP|MISSED|GOT|error:'
  cp "$RUNNER_TEMP"/keep/chrome/*.js src/chrome/; echo "LOOP on the change $i"
  node --test $T 2>&1 | grep -E 'LOOP|MISSED|GOT|error:'
done
cp "$RUNNER_TEMP/keep/heading-anchor-removed.mjs" test-support/
mv scripts/preview-room/main scripts/preview-room/lab "$RUNNER_TEMP/"
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
AGILITY_DOCK_EVIDENCE=lab-out/after node --test scripts/dev-email-first.test.mjs || s=1
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
node scripts/preview-room/print.mjs
exit $s
