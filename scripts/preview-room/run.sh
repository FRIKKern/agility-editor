# Lab only. Traces the Load dialog's press with the first helper, on the change.
cp scripts/preview-room/lab/reset-trace.mjs test-support/reset.mjs
for i in 1 2 3 4 5 6 7 8; do
  node --test scripts/dev-mail-preview.test.mjs > one.txt 2>&1 && echo "MEASURE $i pass" \
    || echo "MEASURE $i $(grep -m1 'error:' one.txt)"
  grep TRACE one.txt
done
exit 0
