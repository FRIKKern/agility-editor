#!/bin/sh
# Trial only, on preview-room-wip: the named browser tests, with pictures. Never on main or a pull request.
export AGILITY_DOCK_EVIDENCE="$PWD/trial-out"
mkdir -p trial-out
node --test --test-concurrency=1 scripts/dev-email-first.test.mjs > trial-out/log.txt 2>&1
s=$?
cat trial-out/log.txt
exit $s
