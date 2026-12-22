# The first save's own case on #965's code, and beside it a page with a draft on main.
s=0; MAIN=8abfe2a953caf05ee28ccdcd42fe53a50266e77a; F=scripts/dev-first-save-stays-put.test.mjs
export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=2048"
mkdir -p "$RUNNER_TEMP/main"
git fetch -q --depth 1 origin $MAIN && git archive FETCH_HEAD | tar -x -C "$RUNNER_TEMP/main" || exit 1
cp -a node_modules "$RUNNER_TEMP/main/"; cp $F "$RUNNER_TEMP/main/$F"
cp test-support/barkpark-rows.mjs "$RUNNER_TEMP/main/test-support/"
echo "=== #965"; node --test $F || s=1
# The same with a line that is as long as the one a page with a draft has.
sed -i "/report('ready', paper.published/{N;s/.*/  report('ready', 'Ready');/}" examples/paper-consumer/app.js
grep -n "report('ready'" examples/paper-consumer/app.js; node --check examples/paper-consumer/app.js || exit 1
echo "=== short"; STATES=published node --test $F || echo "short is red"
echo "=== main"; (cd "$RUNNER_TEMP/main" && STATES=draft node --test $F) || echo "main is red"
exit $s
