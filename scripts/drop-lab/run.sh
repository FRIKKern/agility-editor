export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
node scripts/drop-lab/visit-form-again.mjs
node scripts/drop-lab/print.mjs
