#!/bin/bash
# Lab only, never merged: Undo and Redo from an open text, by mouse and finger, and the browser tests that stand near.
. scripts/lab-run.sh
say undo-press '^ *(not )?ok |^# (pass|fail|UNDO)|error:|^ +[+-] |scrolled|caret can' node --test --test-reporter=tap --test-concurrency=2 scripts/dev-undo-press.test.mjs
for f in scripts/dev-undo-note scripts/dev-bar-undo-reach scripts/dev-history-reload-undo scripts/dev-heading-enter scripts/dev-keyboard-journey scripts/dev-replace-sample-words scripts/dev-scout5-nits src/element/bp-agility-reentry src/element/bp-agility-edge; do
  say "$f" '^ *not ok |^# (pass|fail)|error:|expected|actual|^ +[+-] ' node --test --test-reporter=tap $f.test.mjs
done
done_
