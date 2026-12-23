# LAB, never merge. Which of the two moves the pressed word: main, or one click. The same measuring on both.
s=0
git fetch -q --depth=1 origin 0a7ed56c750d1ba028f8d71ad6e9215800f4c5b7 && git worktree add -q --detach ../main FETCH_HEAD || exit 1
ln -s "$PWD/node_modules" ../main/node_modules
cp scripts/lab-word.test.mjs ../main/scripts/lab-word.test.mjs
for at in "$PWD/../main" "$PWD" "$PWD/../main" "$PWD"; do
  echo "AT $at"
  (cd "$at" && node --test --test-reporter=tap --test-name-pattern='32 px' scripts/lab-word.test.mjs) || true
done
echo OURS
node --test --test-reporter=tap --test-concurrency=2 scripts/m2-captures.mjs scripts/dev-fields-persist.test.mjs || s=1
exit $s
