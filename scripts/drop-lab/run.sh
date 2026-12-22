s=0
export NODE_OPTIONS=--max-old-space-size=2048 AGILITY_PHOTO_CAPTURES=lab-out
mkdir -p lab-out
for f in $(cat scripts/drop-lab/tests.txt); do echo "=== $f"; node --test $f || s=1; done
exit $s
