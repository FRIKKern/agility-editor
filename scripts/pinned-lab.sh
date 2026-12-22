#!/bin/sh
# Lab only, never merged: the reviewed version and main against the faults from the full suite, then the change.
s=0
mkdir -p evidence/change
run() { node --test --test-reporter=tap --test-concurrency=1 $1 || s=1; }
at() { git fetch -q --depth=1 origin "$1" && rm -r src && git checkout -q FETCH_HEAD -- src; }
drag() { for i in 1 2 3 4 5; do run scripts/dev-move-drag-rows.test.mjs; done; }
case "$1" in
old)
  at 39cf4d83051c8c3376064435a123702ad5f72286; echo "== reviewed"
  run "scripts/dev-publish-focus.test.mjs scripts/dev-publish-next-in-view.test.mjs scripts/dev-pinned-asked.test.mjs"
  drag
  node --test --test-reporter=tap --test-name-pattern='last put' scripts/dev-pinned-room.test.mjs || s=1
  at 8abfe2a953caf05ee28ccdcd42fe53a50266e77a; echo "== main"
  run "scripts/dev-publish-focus.test.mjs scripts/dev-publish-next-in-view.test.mjs scripts/dev-pinned-asked.test.mjs"
  drag ;;
change)
  export AGILITY_EVIDENCE_DIR=evidence/change
  run "scripts/dev-publish-focus.test.mjs scripts/dev-publish-next-in-view.test.mjs scripts/dev-pinned-asked.test.mjs
    scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs scripts/dev-pinned-still.test.mjs
    scripts/dev-pinned-tools.test.mjs"
  drag ;;
esac
exit $s
