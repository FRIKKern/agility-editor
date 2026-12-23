export NODE_OPTIONS=--max-old-space-size=2048
for i in 1 2 3 4 5; do node --test --test-reporter=tap test/standalone-trigger-style.test.mjs 2>&1 | grep -E '^(not )?ok |did not reach' | sed 's/^/TRIGGER /'; done
true
