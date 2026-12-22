cp bench.test.mjs scripts/; node --test --test-reporter=tap scripts/bench.test.mjs | grep -E 'BENCH|not ok|error:'
