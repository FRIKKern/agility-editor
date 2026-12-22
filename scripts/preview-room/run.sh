# Lab only. One test measured six times on main's files and six times on the change, then checks and named tests.
s=0
files="src/chrome/mail-preview-markup.js src/chrome/mail-preview-panel.js src/chrome/mail-frame-dialog.js"
mkdir -p lab-out/before lab-out/after keep
cp $files keep/
measure() {
  for i in 1 2 3 4 5 6; do
    node --test scripts/dev-mail-preview.test.mjs > one.txt 2>&1 && echo "MEASURE $1 $i pass" \
      || echo "MEASURE $1 $i $(grep -m1 'error:' one.txt)"
  done
}
cp scripts/preview-room/main/src/chrome/*.js src/chrome/
git show HEAD:scripts/dev-mail-preview.test.mjs > keep-test.mjs
cp scripts/preview-room/main/dev-mail-preview.test.mjs scripts/
measure main
cp keep/*.js src/chrome/
mv keep-test.mjs scripts/dev-mail-preview.test.mjs
measure change
rm -r keep one.txt scripts/preview-room/main
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
AGILITY_DOCK_EVIDENCE=lab-out/after node --test scripts/dev-email-first.test.mjs || s=1
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
node scripts/preview-room/print.mjs
exit $s
