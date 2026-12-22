# Lab only. Whether a press in a dialog goes to the email under it, column movement on both, then named tests.
s=0
files="src/chrome/mail-preview-markup.js src/chrome/mail-preview-panel.js src/chrome/mail-frame-dialog.js"
mkdir -p lab-out/before lab-out/after keep
cp $files keep/
cp scripts/preview-room/main/src/chrome/*.js src/chrome/
echo "main's files"; node --test scripts/preview-room/lab/columns.test.mjs | grep -E 'COLUMNS|not ok'
cp keep/*.js src/chrome/
echo "the change"; node --test scripts/preview-room/lab/columns.test.mjs | grep -E 'COLUMNS|not ok'
cp test-support/reset.mjs keep/
cp scripts/preview-room/lab/reset-lab.mjs test-support/reset.mjs
for i in 1 2 3 4 5 6 7 8; do
  node --test scripts/dev-mail-preview.test.mjs > one.txt 2>&1 && echo "MEASURE $i pass" \
    || { echo "MEASURE $i $(grep -m1 'error:' one.txt)"; s=1; }
  grep -E 'MISS|PRESS' one.txt
done
cp keep/reset.mjs test-support/
rm -r keep one.txt scripts/preview-room/main scripts/preview-room/lab
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
exit $s
