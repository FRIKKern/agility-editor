#!/bin/sh
# Lab only, never merged. The type check, the repo checks and the test whose type was wrong.
s=0
npx --no-install tsc -p jsconfig.json || s=1
node scripts/check.mjs || s=1
node --test --test-reporter=tap scripts/dev-list-room.test.mjs || s=1
exit $s
