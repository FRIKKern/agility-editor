#!/bin/sh
# Lab only, never merged: the test that scrolls while the save runs, on this head and with the code before it.
s=0; mkdir -p evidence
t() { node --test --test-reporter=tap --test-concurrency=1 $2 "$1"; }
t scripts/scroll-lab.test.mjs --test-name-pattern=LAB || s=1
echo "HEAD three times"
for i in 1 2 3; do t scripts/dev-publish-why.test.mjs || s=1; done
echo "OLD publish-why.js: the case that scrolls must fail, and only that"
cp scripts/lab-old-publish-why.js src/chrome/publish-why.js
if t scripts/dev-publish-why.test.mjs; then echo "OLD passes: the test proves nothing"; s=1; fi
exit $s
