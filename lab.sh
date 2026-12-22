cp debug.test.mjs scripts/
node --test --test-reporter=tap scripts/debug.test.mjs | grep -E 'DBG|not ok|error'
npx --no-install tsc -p jsconfig.json || true
