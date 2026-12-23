export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
node --test --test-reporter=tap scripts/dev.test.mjs
node scripts/drop-lab/visit-m1.mjs
