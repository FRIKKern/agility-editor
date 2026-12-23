export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
bad=0
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-callout-follow-ups.test.mjs scripts/dev-check-done.test.mjs scripts/dev-delete-block.test.mjs scripts/dev-empty-image.test.mjs scripts/dev-focus-scroll.test.mjs scripts/dev-image-from-computer.test.mjs scripts/dev-inspector-edges.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-inspector-words.test.mjs scripts/dev-layout-escape.test.mjs scripts/dev-mail-anchor-heading.test.mjs scripts/dev-missing-field-words.test.mjs scripts/dev-panel-add-focus.test.mjs scripts/dev-preview-dock-states.test.mjs scripts/dev-publish-request.test.mjs scripts/dev-rich-paragraph.test.mjs scripts/dev-starter-note.test.mjs scripts/dev-tall-block-top.test.mjs scripts/dev-undo-reset-offer.test.mjs scripts/dev.test.mjs || bad=1
exit $bad
