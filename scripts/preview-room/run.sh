# Lab only: the preview keeps its room while a page saves, on main with #978.
s=0
mkdir -p lab-out/before lab-out/after
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
AGILITY_DOCK_EVIDENCE=lab-out/after node --test scripts/dev-email-first.test.mjs || s=1
for f in $(cat scripts/preview-room/tests.txt); do echo "=== $f"; node --test $f || s=1; done
node scripts/preview-room/print.mjs
exit $s
