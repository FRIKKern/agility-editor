M=60efd6fd1298fb79245a135dc5286534fb3e0497
git fetch -q --depth 1 origin $M
git worktree add -q --detach /tmp/labmain $M
(cd /tmp/labmain && npm ci --ignore-scripts --no-audit --no-fund > /dev/null)
cp diag.mjs /tmp/labmain/test-support/diag.mjs
cd /tmp/labmain && node --test --test-reporter=tap test-support/diag.mjs | grep -E 'DIAG|error|not ok'
