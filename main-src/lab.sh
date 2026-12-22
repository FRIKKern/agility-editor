# LAB, never merge. Pictures of today or of the new look.
[ "$1" = today ] && { cp -R main-src/base/. src/; }
rm -rf shots; node --max-old-space-size=2048 --test scripts/dev-calm-shots.test.mjs; s=$?
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
echo SHOTEND
exit $s
