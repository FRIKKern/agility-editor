export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
bad=0
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-address-start.test.mjs scripts/dev-calm-follow.test.mjs scripts/dev-check-to-publish.test.mjs scripts/dev-delete-rows.test.mjs scripts/dev-empty-page.test.mjs scripts/dev-form-group.test.mjs scripts/dev-inspector-apply.test.mjs scripts/dev-inspector-last-field.test.mjs scripts/dev-inspector-save-fails.test.mjs scripts/dev-keyboard-edit.test.mjs scripts/dev-layout-landed.test.mjs scripts/dev-mail-form-proof.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-preview-sheet-focus.test.mjs scripts/dev-reflow-320.test.mjs scripts/dev-rtl-words.test.mjs scripts/dev-suggested-target.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-unseen-image.test.mjs scripts/m3-a11y-recordings.test.mjs || bad=1
exit $bad
