#!/bin/sh
# Lab only, never merged.
s=0
export AGILITY_EVIDENCE_DIR=evidence
mkdir -p evidence
W='(reload|Reset|newer version|page is replaced|saves that|connection that breaks|someone else|answer is lost|no answer at all).*, page$'
C='(opens another page, at the same|middle of Reset).*, page$'
t() { node --test --test-reporter=tap --test-concurrency=2 "$@" || s=1; }
case "$1" in
new) node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1
  t test/undo-own-page.test.mjs test/undo-reload.test.mjs src/chrome/standalone-history-store.test.mjs \
    src/chrome/standalone-undo-note.test.mjs test/text-owner-list.test.mjs test/own-page-no-barkpark.test.mjs \
    scripts/dev-undo-opened-anew.test.mjs scripts/dev-history-reload-undo.test.mjs scripts/dev-undo-note.test.mjs \
    test/undo-storage-note.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-save-conflict.test.mjs \
    scripts/dev-draft-size.test.mjs scripts/dev-save-leave.test.mjs
  node scripts/text-owner.mjs --known --only "$W" || s=1
  TEXT_OWNER_ONLY='^(Undo after a reload|a reload in the middle)' node --test --test-reporter=tap scripts/text-owner-proof.mjs || s=1 ;;
old) echo "== src of the base: the cases must be red"
  git fetch -q --depth=1 origin c4e5d802e7664055c9f285d24dd90414022edb08 && rm -r src && git checkout -q FETCH_HEAD -- src || exit 1
  node --test --test-reporter=tap test/undo-own-page.test.mjs > a.txt; grep -E '^(not )?ok|^# (pass|fail)' a.txt
  test "$(grep -c '^not ok' a.txt)" = 15 || s=1
  node --test --test-reporter=tap scripts/dev-undo-opened-anew.test.mjs && s=1
  node scripts/text-owner.mjs --only "$C" > b.txt; grep -E 'RED|^pass|pass\.' b.txt
  test "$(grep -c '^RED' b.txt)" = 2 || s=1 ;;
esac
exit $s
