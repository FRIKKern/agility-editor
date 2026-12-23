export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-panel-away.test.mjs src/chrome/panel-away*.test.mjs src/chrome/write-hint.test.mjs; bad=$?
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-bound-callout.test.mjs scripts/dev-canvas-text-phone.test.mjs scripts/dev-chosen-mark.test.mjs scripts/dev-edit-note-words.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-form-stays.test.mjs scripts/dev-inspector-collections.test.mjs scripts/dev-inspector-long-path.test.mjs scripts/dev-inspector-tall-field.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-mail-alt-mailto.test.mjs scripts/dev-mail-relative-action.test.mjs scripts/dev-note-place.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-proof-plain.test.mjs scripts/dev-replace-sample-words.test.mjs scripts/dev-scout7-finish.test.mjs scripts/dev-surface-show-field.test.mjs scripts/dev-tui-width-stable.test.mjs scripts/dev-width-tools-text.test.mjs || bad=1
node scripts/drop-lab/print.mjs
exit $bad
