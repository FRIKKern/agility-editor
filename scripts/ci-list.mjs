// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard), its place.
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything is planned
// A draft (DRAFT=true) gets `checks` and the tests near its change, under names of their own; where those can't be
// told, it gets the whole list (scripts/ci-near.mjs).
import { appendFileSync, readFileSync } from 'node:fs';
import { nearParts } from './ci-near.mjs';

export const CAP = 15;
export const PLACES = [1, 2, 3, 4];
const TEST_PLACES = [1, 2, 3, 1, 2, 3, 1, 2, 3, 4, 4];
const CHECKS = 'checks';
export const JOBS = [
  // Who owns the author's words while the page saves, loads, undoes or changes size: red when a case is wrong that is
  // not listed in test-support/text-owner-today, or passes and is still listed.
  {
    name: 'who owns the words',
    run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known',
    minutes: 15,
    place: 4,
  },
  // agility may hold 4 GitHub-hosted jobs at once, main included. So each job has one of four places, and a place runs
  // one job at a time, whichever run it belongs to (the concurrency group in pr.yml and main.yml). plan and gate, some
  // seconds each, have none, and a pull request into a branch with older workflow files runs beside the four.
  // The places are filled by the times of runs on 23 December, so that they end about together. Move a job when one
  // place gets much longer than the others.
  // Under that cap fewer, longer jobs finish sooner, so checks and typecheck share one job (both always run).
  {
    name: CHECKS,
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
    place: 4,
  },
  // The test files in eleven parts of about equal length (scripts/ci-tests.mjs), some 8 minutes each.
  ...TEST_PLACES.map((place, i) => ({
    name: `tests ${i + 1} of ${TEST_PLACES.length}`,
    run: `node scripts/ci-tests.mjs ${i + 1}/${TEST_PLACES.length}`,
    minutes: 12,
    place,
  })),
  { name: 'M2.1 trace replay', run: 'node --test scripts/m2-traces.mjs', minutes: 5, place: 2 },
  { name: 'M2.3 standalone captures', run: 'node --test scripts/m2-captures.mjs', minutes: 5, place: 3 },
  { name: 'Fluid section box law', run: 'node --test scripts/dev-m2-fluid.mjs', minutes: 15, place: 4 },
  // M4.3: next build and astro build of both starters against a stand-in Barkpark on 127.0.0.1, pages, redirects,
  // the sitemap, a drafts preview and both refusals (scripts/m4-starters-build.mjs). Pure Node, no browser.
  {
    name: 'M4.3 starter builds',
    run: 'npm --prefix starters/next ci --ignore-scripts --no-audit --no-fund'
      + ' && npm --prefix starters/astro ci --ignore-scripts --no-audit --no-fund'
      + ' && node scripts/m4-starters-build.mjs',
    minutes: 10,
    place: 1,
  },
];
// LAB, never merge: only what is near this change.
JOBS.splice(0, JOBS.length, { name: 'pictures', minutes: 5, place: 3,
  run: 'AGILITY_EVIDENCE_DIR=evidence node --test scripts/dev-edit-paragraph.test.mjs; s=$?; '
    + 'for f in evidence/narrow*.png; do echo "PIC $f"; base64 -w 0 $f; echo; done; exit $s' },
  { name: 'types and checks', minutes: 5, place: 4, run: 's=0; npx --no-install tsc -p jsconfig.json || s=1; '
    + 'node scripts/check.mjs || true; exit $s' },
  { name: 'tests beside it', minutes: 12, place: 3, run: 'node scripts/ci-tests.mjs files test/edit-paragraph-keeps.test.mjs '
    + 'test/sdk-unsaved.test.mjs test/paper-unsaved.test.mjs test/sdk-guide-random.test.mjs '
    + 'src/chrome/binding-panel.test.mjs test/every-letter-click.test.mjs test/every-letter.test.mjs '
    + 'scripts/dev-press-at-foot.test.mjs scripts/dev-one-click.test.mjs scripts/dev-address-start.test.mjs' },
  ...[
 {
  "name": "who owns the words",
  "run": "AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known",
  "minutes": 15,
  "place": 4
 },
 {
  "name": "the form cases can fail",
  "run": "node --test scripts/text-owner-proof.mjs",
  "minutes": 15,
  "place": 1
 },
 {
  "name": "draft tests 1 of 2",
  "run": "AGILITY_EVIDENCE_DIR=evidence node scripts/ci-tests.mjs files judge/browser/m1-chrome-ax.test.mjs judge/browser/m3-focal.test.mjs judge/browser/m3-site-styles.test.mjs judge/lib/feel-latency.test.mjs judge/m4-site-ships.test.mjs judge/m5-block-contracts.test.mjs judge/m5-golden-migration.test.mjs judge/m5-heatmap.test.mjs judge/m6-proposals-admission.test.mjs scripts/dev-add-field-back.test.mjs scripts/dev-beside-block-moves.test.mjs scripts/dev-block-palette-order.test.mjs scripts/dev-bound-callout.test.mjs scripts/dev-callout-follow-ups.test.mjs scripts/dev-check-large-text.test.mjs scripts/dev-delete-rows.test.mjs scripts/dev-draft-fields.test.mjs scripts/dev-edit-paragraph.test.mjs scripts/dev-figure-caption.test.mjs scripts/dev-form-group.test.mjs scripts/dev-host-says.test.mjs scripts/dev-inspector-bound.test.mjs scripts/dev-inspector-save-fails.test.mjs scripts/dev-live-failed-picture.test.mjs scripts/dev-m4-perf.test.mjs scripts/dev-mail-anchor-heading.test.mjs scripts/dev-mail-row.test.mjs scripts/dev-mail-unsupported.test.mjs scripts/dev-move-drag-rows.test.mjs scripts/dev-palette-basics.test.mjs scripts/dev-panel-stays-put.test.mjs scripts/dev-picture-drop-edges.test.mjs scripts/dev-proof-measurement.test.mjs scripts/dev-publish-pair.test.mjs scripts/dev-reader-polish.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-rich-paragraph.test.mjs scripts/dev-server-close.test.mjs scripts/dev-server.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-tui-art-scheme.test.mjs scripts/dev-tui-fit.test.mjs scripts/dev-type-pairs.test.mjs scripts/dev-undo-note.test.mjs scripts/dev-view-still.test.mjs scripts/dev-viewport-phone.test.mjs scripts/dev-viewport.test.mjs scripts/lib/draft-server-error.test.mjs scripts/lib/inset-section.test.mjs scripts/lib/no-browser.test.mjs scripts/live-anchor.test.mjs scripts/live-prose.test.mjs scripts/live-reader-names.test.mjs src/canvas/grid-reads.test.mjs src/canvas/page-render-options.test.mjs src/canvas/picture-room.test.mjs src/canvas/site-render-options.test.mjs src/chrome/back-to-proof.test.mjs src/chrome/bar-check-page.test.mjs src/chrome/bar-said.test.mjs src/chrome/bar-undo-keys.test.mjs src/chrome/bar.test.mjs src/chrome/binding-add-back-name.test.mjs src/chrome/binding-add-back.test.mjs src/chrome/block-inspector-column.test.mjs src/chrome/block-inspector-row.test.mjs src/chrome/block-inspector-tab-apply.test.mjs src/chrome/callout-quote-parity.test.mjs src/chrome/command-palette-ownership.test.mjs src/chrome/comments-panel.test.mjs src/chrome/empty-page-held.test.mjs src/chrome/empty-page-start.test.mjs src/chrome/figure-caption-parity.test.mjs src/chrome/find-replace.test.mjs src/chrome/first-visit-proof.test.mjs src/chrome/health-panel.test.mjs src/chrome/layers-panel.test.mjs src/chrome/list-parity.test.mjs src/chrome/no-block-ids.test.mjs src/chrome/palette-mount.test.mjs src/chrome/panel-away-focus.test.mjs src/chrome/panel-away-list.test.mjs src/chrome/panel-line.test.mjs src/chrome/panel-move.test.mjs src/chrome/picture-answers.test.mjs src/chrome/picture-itself.test.mjs src/chrome/picture-late.test.mjs src/chrome/picture-page.test.mjs src/chrome/proof-quiet.test.mjs src/chrome/proof-state-word.test.mjs src/chrome/publish-place.test.mjs src/chrome/said-answer.test.mjs src/chrome/shell-shapes.test.mjs src/chrome/standalone-check-words.test.mjs src/chrome/standalone-first-load.test.mjs src/chrome/standalone-history-one-undo.test.mjs src/chrome/standalone-reset-empty.test.mjs src/chrome/standalone-reset-focus.test.mjs src/chrome/standalone-shell-save.test.mjs src/chrome/standalone-shell-size.test.mjs src/chrome/surface-headings.test.mjs src/chrome/surface-parity-bound.test.mjs src/chrome/tui-title-parity.test.mjs src/chrome/unsaved-fields.test.mjs src/chrome/viewport-mount.test.mjs src/chrome/web-summary.test.mjs src/core/web-address.test.mjs src/element/article-choose-again.test.mjs src/element/article-flow-review.test.mjs src/element/article-flow.test.mjs src/element/article-key-boundaries.test.mjs src/element/article-key-queue.test.mjs src/element/article-move-part.test.mjs src/element/article-order-overlap.test.mjs src/element/article-order.test.mjs src/element/article-write.test.mjs src/element/article-writing.test.mjs src/element/bp-agility-edge.test.mjs src/element/bp-agility-m1.test.mjs src/element/bp-agility-multiselect.test.mjs src/element/bp-agility-pointer.test.mjs src/element/bp-agility-reentry2.test.mjs src/element/bp-agility-reentry4.test.mjs src/element/bp-agility-reentry5.test.mjs src/element/canvas-text-edit-keeps.test.mjs src/element/continuous-writing.test.mjs src/element/controller-binding.test.mjs src/element/controller-history.test.mjs src/element/controller-migrate.test.mjs src/element/core-ops.test.mjs src/element/delete-block-rows.test.mjs src/element/delete-block.test.mjs src/element/embed-contract.test.mjs src/element/empty-paragraph.test.mjs src/element/field-flow.test.mjs src/element/fit-frame-writing.test.mjs src/element/keyboard-runs.test.mjs src/element/move-says-both.test.mjs src/element/palette-while-saving.test.mjs src/element/proposal-review.test.mjs src/element/undo-said.test.mjs src/element/write-while-saving.test.mjs src/element/writing-page-order.test.mjs src/element/writing-palette.test.mjs test/article-edits.test.mjs test/article-frames.test.mjs test/article-mode.test.mjs test/article-parity.test.mjs test/block-handle.test.mjs test/block-outline-contrast.test.mjs test/block-palette-popover.test.mjs test/canvas-live-registry.test.mjs test/column-limit.test.mjs test/command-palette-dialog.test.mjs test/edit-paragraph-keeps.test.mjs test/every-letter-app.test.mjs test/focal-frames.test.mjs test/golden-paragraphs.test.mjs test/header-room.test.mjs test/host-check.test.mjs test/keep-the-look.test.mjs test/m3-derived-default.test.mjs test/m3-layout-pin-reset.test.mjs test/m3-wide-only-edits.test.mjs test/moved-space.test.mjs test/one-click-letters.test.mjs test/open-text-while-saving.test.mjs test/own-marks-while-saving.test.mjs test/own-page-no-barkpark.test.mjs test/page-render-catalog.test.mjs test/page-render.test.mjs test/part-while-saving.test.mjs test/picture-file.test.mjs test/reader-article.test.mjs test/reader-font.test.mjs test/reader-measure.test.mjs test/ready-columns.test.mjs test/reset-keeps-words.test.mjs test/sdk-paper.test.mjs test/sdk-parts.test.mjs test/sdk-reconcile.test.mjs test/sdk-server.test.mjs test/site-dev-server.test.mjs test/site-render.test.mjs test/site-styles-publish.test.mjs test/site-styles-src.test.mjs test/srgb-profile.test.mjs test/standalone-refused.test.mjs test/standalone-size.test.mjs test/starter-palette.test.mjs test/starter-site-fetch.test.mjs",
  "minutes": 12,
  "place": 2
 },
 {
  "name": "draft tests 2 of 2",
  "run": "AGILITY_EVIDENCE_DIR=evidence node scripts/ci-tests.mjs files judge/browser/m1-journeys.test.mjs judge/browser/m1-stress.test.mjs scripts/dev-binding-name.test.mjs scripts/dev-bound-figure.test.mjs scripts/dev-callout-look.test.mjs scripts/dev-columns.test.mjs scripts/dev-delete-block.test.mjs scripts/dev-draft-size.test.mjs scripts/dev-empty-image.test.mjs scripts/dev-fields-persist.test.mjs scripts/dev-image-parity.test.mjs scripts/dev-inspector-collections.test.mjs scripts/dev-inspector-list-apply.test.mjs scripts/dev-inspector-long-path.test.mjs scripts/dev-inspector-tall-field.test.mjs scripts/dev-inspector-words.test.mjs scripts/dev-keyboard-move-past.test.mjs scripts/dev-keyboard-move-top.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-large-text-frame.test.mjs scripts/dev-link-header-layout.test.mjs scripts/dev-list-room.test.mjs scripts/dev-live-layout.test.mjs scripts/dev-live-reader-names.test.mjs scripts/dev-live-reader.test.mjs scripts/dev-long-words.test.mjs scripts/dev-m1-parity.test.mjs scripts/dev-mail-alt-mailto.test.mjs scripts/dev-mail-budget-wrap.test.mjs scripts/dev-mail-preview.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-picture-drop.test.mjs scripts/dev-start-image.test.mjs scripts/dev-surface-parity.test.mjs scripts/dev-tui-width-fits.test.mjs scripts/dev-tui-width-stable.test.mjs scripts/dev-viewport-width.test.mjs scripts/dev-wide-choice.test.mjs scripts/dev.test.mjs scripts/lib/live-frames.test.mjs scripts/lib/live-page.test.mjs scripts/lib/proof-canvas.test.mjs scripts/live-action.test.mjs scripts/live-figure.test.mjs scripts/live-list.test.mjs scripts/live-reader-blocks.test.mjs scripts/live-reader-gaps.test.mjs scripts/m2-captures.test.mjs scripts/m3-a11y-recordings.test.mjs scripts/pack-embed.test.mjs scripts/starter-tokens.test.mjs src/canvas/article-reads.test.mjs src/canvas/block-said.test.mjs src/canvas/caret-at.test.mjs src/canvas/chosen-frame.test.mjs src/canvas/empty-page.test.mjs src/canvas/form.test.mjs src/canvas/page-render-catalog-reads.test.mjs src/canvas/pointer.test.mjs src/canvas/site-render-reads.test.mjs src/chrome/bar-publish-wrap.test.mjs src/chrome/binding-mount.test.mjs src/chrome/block-inspector-anchor.test.mjs src/chrome/block-inspector-file.test.mjs src/chrome/block-inspector-place.test.mjs src/chrome/block-inspector-save-wait.test.mjs src/chrome/bound-parity.test.mjs src/chrome/callout-look.test.mjs src/chrome/check-skip.test.mjs src/chrome/command-palette-lifecycle.test.mjs src/chrome/command-palette-remount.test.mjs src/chrome/command-palette.test.mjs src/chrome/diff-panel.test.mjs src/chrome/field-border.test.mjs src/chrome/field-ledger.test.mjs src/chrome/health-panel.test.js src/chrome/inspector-sheet-room.test.mjs src/chrome/missing-field-notes.test.mjs src/chrome/narrow-insets.test.mjs src/chrome/panel-away.test.mjs src/chrome/panel-line-words.test.mjs src/chrome/picture-words.test.mjs src/chrome/place-escape.test.mjs src/chrome/place-inspector.test.mjs src/chrome/place-landed.test.mjs src/chrome/press-stays.test.mjs src/chrome/preview-dock.test.mjs src/chrome/proof-headline-surfaces.test.mjs src/chrome/proof-line-order.test.mjs src/chrome/proof-panel.test.mjs src/chrome/said-place.test.mjs src/chrome/standalone-conflict-edit.test.mjs src/chrome/standalone-conflict-reset.test.mjs src/chrome/standalone-conflict.test.mjs src/chrome/standalone-first-frame.test.mjs src/chrome/standalone-history-store.test.mjs src/chrome/standalone-leave.test.mjs src/chrome/standalone-publish.test.mjs src/chrome/standalone-reset.test.mjs src/chrome/standalone-save-words.test.mjs src/chrome/standalone-shell.test.mjs src/chrome/standalone-undo-note.test.mjs src/chrome/surface-switch-canvas.test.mjs src/chrome/surface-switch.test.mjs src/chrome/tall-block-top.test.mjs src/chrome/unsaved-technical.test.mjs src/chrome/unsaved-words.test.mjs src/chrome/viewport-bar.test.mjs src/chrome/writing-page.test.mjs src/element/article-choose.test.mjs src/element/article-flow-frames.test.mjs src/element/article-history-queue.test.mjs src/element/article-layout.test.mjs src/element/article-lift.test.mjs src/element/article-order-edges.test.mjs src/element/bp-agility-reentry.test.mjs src/element/bp-agility-reentry3.test.mjs src/element/bp-agility-reentry6.test.mjs src/element/bp-agility.test.mjs src/element/canvas-input-roving.test.mjs src/element/canvas-text-edit-input.test.mjs src/element/canvas-text-edit.test.mjs src/element/caption-action.test.mjs src/element/columns-said.test.mjs src/element/commit.test.mjs src/element/controller-reentry.test.mjs src/element/controller.test.mjs src/element/drop-said.test.mjs src/element/edit-hint.test.mjs src/element/fit-frame-chrome.test.mjs src/element/fit-frame-text.test.mjs src/element/fit-frame.test.mjs src/element/group-gestures.test.mjs src/element/heading-writing.test.mjs src/element/key-note-layout.test.mjs src/element/key-note-moved.test.mjs src/element/keyboard-landed.test.mjs src/element/keyboard-said.test.mjs src/element/palette-mount.test.mjs src/element/proof.test.mjs test/article-paragraph-mode.test.mjs test/calm-bar.test.mjs test/canvas-fit.test.mjs test/canvas-live-structured.test.mjs test/canvas-proto-ids.test.mjs test/caret-certain.test.mjs test/caret-stays.test.mjs test/catalog-projection.test.mjs test/check.test.mjs test/chrome-elements.test.mjs test/ci-tests.test.mjs test/editor-history-sequences.test.mjs test/figure-aspect.test.mjs test/fit-frame-open-box.test.mjs test/late-while-saving.test.mjs test/m3-wide-only-frame.test.mjs test/m3-wide-only-remote.test.mjs test/new-page.test.mjs test/no-colour-output.test.mjs test/no-colour.test.mjs test/note-sentences.test.mjs test/page-query.test.mjs test/page-shape-goldens.test.mjs test/publish-why.test.mjs test/reader-heading-scale.test.mjs test/reset-random-orders.test.mjs test/rich-action-label.test.mjs test/roadmap-svg-desc.test.mjs test/roadmap.test.mjs test/save-turns-app.test.mjs test/sdk-guide.test.mjs test/sdk-pack.test.mjs test/steps-while-saving.test.mjs test/text-line.test.mjs test/undo-first-letters.test.mjs test/undo-open-text.test.mjs test/undo-reload.test.mjs test/undo-under-heading.test.mjs test/view-menu.test.mjs test/website-starters.test.mjs test/write-on-below.test.mjs scripts/dev-address-start.test.mjs scripts/dev-undo-reset-offer.test.mjs",
  "minutes": 12,
  "place": 3
 }
]);
// Paths whose change needs the browser judge on a PR (the judge arrives in a later PR; until then nothing runs it).
export const JUDGE_PATHS = [/^src\//, /^feel\//, /^judge\//];

/** @param {string[] | null} changed
 * @param {{ parts: string[][], own: string[] } | null} [near] a draft's test files in parts, and its listed jobs */
export function plan(changed, near = null) {
  const over = JOBS.filter((j) => !(j.minutes > 0 && j.minutes <= CAP));
  if (over.length) throw new Error(`over the ${CAP}-minute cap, shard them: ${over.map((j) => j.name).join(', ')}`);
  const lost = JOBS.filter((j) => !PLACES.includes(j.place));
  if (lost.length) throw new Error(`in none of the ${PLACES.length} places: ${lost.map((j) => j.name).join(', ')}`);
  const names = JOBS.map((j) => j.name);
  if (new Set(names).size !== names.length) throw new Error('two jobs share a name');
  const judge = changed === null ? true : changed.some((p) => JUDGE_PATHS.some((re) => re.test(p)));
  if (!near) return { matrix: { include: JOBS }, judge };
  const tests = near.parts.map((files, i) => ({
    name: `draft tests ${i + 1} of ${near.parts.length}`,
    run: `node scripts/ci-tests.mjs files ${files.join(' ')}`,
    minutes: 12,
    place: i + 1,
  }));
  return { matrix: { include: [...JOBS.filter((j) => [CHECKS, ...near.own].includes(j.name)), ...tests] }, judge };
}

if (process.argv[1] && process.argv[1].endsWith('ci-list.mjs') && process.argv[2] === 'plan') {
  const file = process.argv[3];
  const data = file ? readFileSync(file, 'utf8') : null;
  const changed = data === null ? null : data.split(data.includes('\0') ? '\0' : '\n').filter(Boolean);
  const draft = process.env.DRAFT === 'true' && changed;
  const { matrix, judge } = plan(changed, draft ? nearParts(draft, JOBS) : null);
  const out = `matrix=${JSON.stringify(matrix)}\njudge=${judge}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
