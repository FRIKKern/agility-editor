export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
node --test scripts/drop-lab/now.test.mjs || true
