# Lab only. The reworked change: types, checks, the new test with pictures, then named tests.
s=0
mkdir -p lab-out/before lab-out/after
rm -rf scripts/preview-room/main scripts/preview-room/lab
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
AGILITY_DOCK_EVIDENCE=lab-out/after node --test scripts/dev-email-first.test.mjs || s=1
for i in 1 2 3 4 5; do node --test scripts/dev-mail-preview.test.mjs > one.txt 2>&1 && echo "MEASURE $i pass" \
  || { echo "MEASURE $i"; s=1; cat one.txt; }; done
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
node scripts/preview-room/print.mjs
exit $s
