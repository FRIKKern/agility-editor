node --test src/canvas/picture-room.test.mjs src/canvas/figure-reads.test.mjs src/canvas/figure-unloaded.test.mjs || true
npx --no-install tsc -p jsconfig.json || true
node scripts/check.mjs | grep -v '^ok' || true
node lab-unbind.mjs
