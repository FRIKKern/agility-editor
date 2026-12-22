# What #965's last commit needs a browser and the whole repository for: the checks, the types, Paper's own tests and the
# case for the first save.
s=0; export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=2048"
node scripts/check.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
for f in test/open-published-app.test.mjs test/open-published.test.mjs test/open-published-guards.test.mjs \
  test/open-published-orders.test.mjs test/own-page-no-barkpark.test.mjs test/paper-refused.test.mjs \
  test/paper-unsaved.test.mjs test/sdk-server.test.mjs scripts/dev-first-save-stays-put.test.mjs; do
  echo "=== $f"; node --test "$f" || s=1
done
exit $s
