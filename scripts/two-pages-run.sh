# Runs the two-pages lab on this code and, beside it, on main.
s=0
MAIN=ab6524df2764301051ce5ce0648d0c53f957399f
export LAB_OUT="$PWD/lab-out.jsonl"
FILES="scripts/two-pages.mjs scripts/two-pages-typing.mjs test-support/two-pages-server.mjs test-support/two-pages-tab.mjs"
mkdir -p "$RUNNER_TEMP/main"
git fetch -q --depth 1 origin $MAIN && git archive FETCH_HEAD | tar -x -C "$RUNNER_TEMP/main" || exit 1
cp -a node_modules "$RUNNER_TEMP/main/"
for f in $FILES; do cp "$f" "$RUNNER_TEMP/main/$f"; done
for part in scripts/two-pages.mjs scripts/two-pages-typing.mjs; do
  TREE=branch node --test "$part" > "$RUNNER_TEMP/branch.log" 2>&1 & one=$!
  (cd "$RUNNER_TEMP/main" && TREE=main node --test "$part") > "$RUNNER_TEMP/main.log" 2>&1 & two=$!
  wait $one || s=1
  wait $two || s=1
  echo "=== $part, #965"; cat "$RUNNER_TEMP/branch.log"; echo "=== $part, main"; cat "$RUNNER_TEMP/main.log"
done
node scripts/two-pages-print.mjs "$LAB_OUT"
exit $s
