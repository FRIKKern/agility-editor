s=0
node scripts/photo-lab/lab.mjs || s=1
node scripts/photo-lab/print.mjs
exit $s
