mkdir -p lab-out
node scripts/photo-lab/lab.mjs; s=$?
node scripts/photo-lab/print.mjs
exit $s
