npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
node lab-show.mjs
