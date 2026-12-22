# Lab only. The new test against main's three files first, with pictures, then checks and named tests on the change.
s=0
new=scripts/dev-email-first.test.mjs
files="src/chrome/mail-preview-markup.js src/chrome/mail-preview-panel.js src/chrome/mail-frame-dialog.js"
mkdir -p lab-out keep
cp $files keep/
cp scripts/preview-room/main/src/chrome/*.js src/chrome/
echo "=== RED on main's files"
AGILITY_DOCK_EVIDENCE=lab-out/before node --test $new && { echo "NOT RED"; s=1; }
cp keep/*.js src/chrome/
rm -r keep
npx --no-install tsc -p jsconfig.json || s=1
rm -r scripts/preview-room/main
node scripts/check.mjs || s=1
echo "=== GREEN $new"
AGILITY_DOCK_EVIDENCE=lab-out/after node --test $new || s=1
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
node scripts/preview-room/print.mjs
exit $s
