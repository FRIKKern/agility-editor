git fetch -q --depth 1 origin 8abfe2a953caf05ee28ccdcd42fe53a50266e77a
git worktree add -q --detach /tmp/labmain 8abfe2a953caf05ee28ccdcd42fe53a50266e77a
(cd /tmp/labmain && npm ci --ignore-scripts --no-audit --no-fund > /dev/null)
cp -r /tmp/labmain /tmp/labfix
cp src/canvas/figure.js src/canvas/picture-room.js /tmp/labfix/src/canvas/
for d in main fix; do
  cp panel-lab.mjs /tmp/lab$d/test-support/text-owner-panel.mjs
  cp test-support/text-owner-cases.mjs /tmp/lab$d/test-support/
  (cd /tmp/lab$d && node scripts/text-owner.mjs --only '^press ' | sed -n "s/^.*SAW/SAW $d/p; /stopped/p") || true
done
