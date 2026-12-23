export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-press-at-foot.test.mjs scripts/dev-panel-away.test.mjs scripts/dev-place-fields.test.mjs src/chrome/panel-away-press.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-panel-add-focus.test.mjs scripts/dev-add-during-save.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-callout-follow-ups.test.mjs; bad=$?
exit $bad
