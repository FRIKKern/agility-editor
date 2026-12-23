export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-press-at-foot.test.mjs scripts/dev-blank-rest.test.mjs scripts/dev-panel-rest.test.mjs; bad=$?
node scripts/drop-lab/print.mjs
node --test --test-reporter=tap --test-concurrency=2 scripts/dev-panel-away.test.mjs scripts/dev-new-page.test.mjs scripts/dev-new-page-hands.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-undo-reset-offer.test.mjs scripts/dev-width-tools-text.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-panel-add-focus.test.mjs scripts/dev-add-during-save.test.mjs scripts/dev-callout-follow-ups.test.mjs scripts/dev-fields-persist.test.mjs scripts/dev-empty-page.test.mjs scripts/dev-inspector-short-window.test.mjs scripts/dev-docked-tab.test.mjs judge/browser/m1-chrome-ax.test.mjs || bad=1
exit $bad
