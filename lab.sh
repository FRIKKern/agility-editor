OLD=d583ffa224a530dec2725e1c37280b3bfc57a218
git fetch -q --depth 1 origin $OLD
git worktree add -q --detach /tmp/labold $OLD
cp -r node_modules /tmp/labold/
echo "== new: types, checks"; npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
echo "== lab presses"; node lab-unbind.mjs || true
cp scripts/dev-panel-stays-put.test.mjs /tmp/labold/scripts/
for d in /tmp/labold .; do echo "== review findings in $d"
  (cd $d && node --test --test-concurrency=2 --test-reporter=tap judge/browser/m3-focal.test.mjs scripts/dev-image-parity.test.mjs \
    scripts/dev-panel-stays-put.test.mjs | grep -E '^ *not ok|error:|^# (pass|fail)|there and back|changed_px') || true; done
echo "== new: units"; node --test --test-reporter=tap src/canvas/*.test.mjs src/element/*.test.mjs | grep -E '^ *not ok|error:|^# (pass|fail)' || true
