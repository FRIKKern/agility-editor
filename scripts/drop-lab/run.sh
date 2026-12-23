export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
node --test --test-reporter=tap --test-concurrency=2 src/chrome/panel-away-press.test.mjs src/chrome/panel-away-focus.test.mjs src/chrome/panel-away.test.mjs src/chrome/panel-away-list.test.mjs src/chrome/block-inspector-row.test.mjs src/chrome/write-hint.test.mjs src/chrome/empty-page-start.test.mjs src/chrome/writing-page.test.mjs src/chrome/press-stays.test.mjs src/chrome/panel-line.test.mjs src/chrome/panel-line-words.test.mjs src/chrome/panel-move.test.mjs src/chrome/inspector-pinned-row.test.mjs src/chrome/inspector-sheet-focus.test.mjs test/new-page.test.mjs test/note-sentences.test.mjs test/one-click-letters.test.mjs test/block-handle.test.mjs; bad=$?
AGILITY_EVIDENCE_DIR=lab-out node --test --test-reporter=tap --test-concurrency=2 scripts/dev-low-picture.test.mjs scripts/dev-press-at-foot.test.mjs scripts/dev-blank-rest.test.mjs scripts/dev-panel-rest.test.mjs scripts/dev-panel-away.test.mjs scripts/dev-edit-note-words.test.mjs || bad=1
node scripts/drop-lab/print.mjs
exit $bad
