npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
R="--test --test-reporter=tap"; G='^ *not ok|error:|^# (pass|fail)'
node $R src/canvas/*.test.mjs src/element/*.test.mjs | grep -E "$G" || true
node $R judge/browser/m3-focal.test.mjs scripts/dev-image-parity.test.mjs scripts/dev-panel-stays-put.test.mjs | grep -E "$G" || true
for i in 1 2 3 4 5 6 7 8; do node $R scripts/dev-binding-name.test.mjs | grep -E "$G" || true; done
