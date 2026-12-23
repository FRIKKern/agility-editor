export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
bad=0
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-article-order.test.mjs scripts/dev-canvas-roving.test.mjs scripts/dev-chosen-hold.test.mjs scripts/dev-docked-tab.test.mjs scripts/dev-error-words.test.mjs scripts/dev-form-questions.test.mjs scripts/dev-inspector-bound.test.mjs scripts/dev-inspector-list-apply.test.mjs scripts/dev-inspector-short-window.test.mjs scripts/dev-keyboard-journey.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-mail-preview.test.mjs scripts/dev-narrow-insets.test.mjs scripts/dev-panel-line-low.test.mjs scripts/dev-proof-note-show.test.mjs scripts/dev-refused-image.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-surface-arrows.test.mjs scripts/dev-tui-fit.test.mjs scripts/dev-viewport-phone.test.mjs || bad=1
exit $bad
