# LAB, never merge. Pictures of the new look, then of today's.
for look in new today; do
  [ $look = today ] && { cp -R main-src/base/. src/; }
  rm -rf shots; node --max-old-space-size=2048 --test scripts/dev-calm-shots.test.mjs; s=$?; mv shots $look
  for f in $look/*.jpg; do echo "SHOT $f"; base64 -w 4000 $f; done
  echo SHOTEND
  [ $look = new ] && kept=$s
done
exit $kept
