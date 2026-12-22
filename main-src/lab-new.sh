# LAB, never merge.
s=0
node --test --test-concurrency=2 test/part-while-saving.test.mjs src/element/article-*.test.mjs \
  src/element/write-while-saving.test.mjs test/steps-while-saving.test.mjs test/late-while-saving.test.mjs \
  src/element/controller*.test.mjs test/undo-reload.test.mjs scripts/dev-move-a-part.test.mjs || s=1
npx --no-install tsc -p jsconfig.json || s=1
rm -rf main-src
node scripts/check.mjs || s=1
exit $s
