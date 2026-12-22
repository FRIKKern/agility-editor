M=60efd6fd1298fb79245a135dc5286534fb3e0497; F=200307a4b7758d1c0fef22fbb7429088ee48dbc5
git fetch -q --depth 1 origin $M $F
npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
for d in fix nothing keeps main; do
  s=$M; case $d in fix|nothing) s=$F;; esac
  git worktree add -q --detach /tmp/lab$d $s; cp -r node_modules /tmp/lab$d/
  cp panel-lab.mjs /tmp/lab$d/test-support/text-owner-panel.mjs
  cp test-support/text-owner-cases.mjs /tmp/lab$d/test-support/
  node break.mjs $d /tmp/lab$d
  (cd /tmp/lab$d && node scripts/text-owner.mjs --only 'press on a panel' \
    | sed -n "s/^/CASE $d /; /SAW\|RED\|pass \|duration_ms: [0-9]\{5\}/p") || true
done
