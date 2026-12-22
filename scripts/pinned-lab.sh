#!/bin/sh
# Lab only, never merged: the reviewed version and main against the fault from the full suite; the change; everything
# that touches a place the page goes to on purpose.
s=0
mkdir -p evidence/change evidence/main evidence/old
run() { node --test --test-reporter=tap --test-concurrency="$1" $2 || s=1; }
at() { git fetch -q --depth=1 origin "$1" && rm -r src && git checkout -q FETCH_HEAD -- src; }
two="scripts/dev-publish-focus.test.mjs scripts/dev-pinned-asked.test.mjs"
case "$1" in
old)
  at 39cf4d83051c8c3376064435a123702ad5f72286; echo "== reviewed"; AGILITY_EVIDENCE_DIR=evidence/old run 1 "$two"
  at 8abfe2a953caf05ee28ccdcd42fe53a50266e77a; echo "== main"; AGILITY_EVIDENCE_DIR=evidence/main run 1 "$two" ;;
change)
  AGILITY_EVIDENCE_DIR=evidence/change run 1 "$two scripts/dev-pinned-room.test.mjs scripts/dev-pinned-beside.test.mjs
    scripts/dev-pinned-still.test.mjs scripts/dev-pinned-tools.test.mjs test/pinned-tools.test.mjs"
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1 ;;
*)
  run 2 "$(cat "scripts/pinned-$1.txt")" ;;
esac
exit $s
