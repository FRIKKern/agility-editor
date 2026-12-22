#!/bin/sh
# Lab only, never merged: five approved changes together. Each job holds one change, or two that share the bar.
s=0; mkdir -p evidence
export AGILITY_EVIDENCE_DIR=evidence
t() { node --test --test-reporter=tap --test-concurrency="$1" $2 || s=1; }
# The cases about + Block of who owns the words, and that they refuse a page that is wrong.
block() {
  node scripts/text-owner.mjs --only '[+] Block' || s=1
  sed "s/^];\$/].filter(({ title }) => title.includes('+ Block'));/" scripts/text-owner-proof.mjs > scripts/lab-proof.mjs
  node --test --test-reporter=tap scripts/lab-proof.mjs || s=1
  rm scripts/lab-proof.mjs; }
case "$1" in
tabs)
  # Pictures of this one aren't needed.
  for i in 1 2 3 4 5; do echo "SET round $i"; AGILITY_EVIDENCE_DIR= t 1 test/standalone-trigger-style.test.mjs; done
  t 1 "scripts/dev-note-sentences.test.mjs scripts/dev-check-done.test.mjs test/note-sentences.test.mjs"
  echo "MAIN: the same test on the calm page's own src, for the count"
  git fetch -q --depth=1 origin f107001d18038cbc294ad26f0dd9292dc0ca8666; rm -r src; git checkout -q FETCH_HEAD -- src
  AGILITY_EVIDENCE_DIR= node --test --test-reporter=tap test/standalone-trigger-style.test.mjs || true ;;
mends)
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1
  t 2 "src/chrome/said-*.test.mjs src/element/edit-hint.test.mjs src/element/key-note-*.test.mjs
    src/element/canvas-text-edit*.test.mjs src/chrome/form-*.test.mjs src/chrome/list-*.test.mjs
    src/chrome/block-inspector*.test.mjs"
  t 1 "scripts/dev-tap-outside.test.mjs scripts/dev-form-questions.test.mjs scripts/dev-inspector-list-apply.test.mjs"
  block ;;
publish)
  node scripts/check.mjs || s=1
  npx --no-install tsc -p jsconfig.json || s=1
  t 2 "test/publish*.test.mjs test/open-published*.test.mjs test/save-turns*.test.mjs test/sdk-*.test.mjs
    test/calm-bar.test.mjs test/header-room.test.mjs test/standalone-size.test.mjs src/chrome/standalone-*.test.mjs"
  t 1 "scripts/dev-publish-why.test.mjs scripts/dev-publish-request.test.mjs scripts/dev-publish-pair.test.mjs
    scripts/dev-publish-focus.test.mjs scripts/dev-publish-next-in-view.test.mjs
    scripts/dev-preview-controls-tabs.test.mjs scripts/dev-check-to-publish.test.mjs
    scripts/dev-check-filled-page.test.mjs" ;;
bar)
  t 2 "src/chrome/said-*.test.mjs src/element/edit-hint.test.mjs src/element/key-note-*.test.mjs
    src/element/canvas-text-edit*.test.mjs src/element/caption-action.test.mjs src/element/keyboard-said.test.mjs
    test/note-sentences.test.mjs src/chrome/bar*.test.mjs src/chrome/check-skip.test.mjs
    src/chrome/first-visit-proof.test.mjs src/chrome/proof-state-word.test.mjs src/chrome/publish-place.test.mjs"
  t 1 "scripts/dev-check-done.test.mjs scripts/dev-said-together.test.mjs scripts/dev-check-says-result.test.mjs
    scripts/dev-tap-outside.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-note-place.test.mjs
    scripts/dev-said-in-use.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-edit-note-words.test.mjs
    scripts/dev-rtl-words.test.mjs" ;;
add)
  t 2 "src/chrome/palette-*.test.mjs src/element/palette-*.test.mjs src/element/writing-palette.test.mjs
    test/block-palette-popover.test.mjs test/text-owner-*.test.mjs"
  t 1 "scripts/dev-add-during-save.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-panel-add-focus.test.mjs
    scripts/dev-palette-basics.test.mjs scripts/dev-palette-said.test.mjs scripts/dev-block-palette-order.test.mjs
    scripts/dev-photo-meanwhile.test.mjs scripts/dev-photo-replaced.test.mjs scripts/dev-reset-undo.test.mjs"
  block ;;
form)
  t 2 "src/chrome/form-*.test.mjs src/chrome/list-*.test.mjs src/chrome/block-inspector*.test.mjs
    src/core/form-*.test.mjs src/core/block-content*.test.mjs src/ops/collection-*.test.mjs
    src/ops/patch-block*.test.mjs"
  t 1 "scripts/dev-form-questions.test.mjs scripts/dev-inspector-collections.test.mjs
    scripts/dev-inspector-list-apply.test.mjs scripts/dev-inspector-apply.test.mjs scripts/dev-error-words.test.mjs
    scripts/dev-list-room.test.mjs scripts/dev-mail-form-proof.test.mjs scripts/dev-form-check.test.mjs
    scripts/dev-focus-scroll.test.mjs" ;;
esac
exit $s
