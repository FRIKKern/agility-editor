M=60efd6fd1298fb79245a135dc5286534fb3e0497; F=d583ffa224a530dec2725e1c37280b3bfc57a218
git fetch -q --depth 1 origin $M $F
git worktree add -q --detach /tmp/labmain $M; git worktree add -q --detach /tmp/labfix $F
(cd /tmp/labmain && npm ci --ignore-scripts --no-audit --no-fund > /dev/null)
cp -r /tmp/labmain/node_modules /tmp/labfix/
npx --no-install tsc -p jsconfig.json || true
for d in main fix; do
  cp panel-lab.mjs /tmp/lab$d/test-support/text-owner-panel.mjs
  cp test-support/text-owner-cases.mjs /tmp/lab$d/test-support/
  for i in 1 2; do (cd /tmp/lab$d && node scripts/text-owner.mjs --only 'press on a panel' \
    | sed -n "s/^/CASE $d /; /SAW\|stopped\|RED\|pass\|Error\|duration_ms: [0-9]\{5\}/p") || true; done
done
