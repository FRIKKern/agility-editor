#!/bin/sh
# Lab only, never merged: the Undo test with the reviewed panel-add.js, where it must fail, and with today's.
s=0
F=src/chrome/panel-add.js
cp $F new.js
git fetch -q --depth=1 origin c8dc9d458a503a5155b7b8342f45a9abcae6f393 && git show FETCH_HEAD:$F > $F
echo "== c8dc9d45's button"
node --test --test-reporter=tap --test-name-pattern='Undo by keys' scripts/dev-panel-add.test.mjs && s=1
mv new.js $F
echo "== change"
node --test --test-reporter=tap --test-name-pattern='Undo by keys' scripts/dev-panel-add.test.mjs || s=1
exit $s
