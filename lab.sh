cp drops-lab.test.mjs scripts/
node --test --test-reporter=tap scripts/drops-lab.test.mjs | grep -E 'DROP|not ok|error'
npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
