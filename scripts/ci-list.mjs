// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'drop lab', run: 'sh scripts/drop-lab/run.sh', minutes: 15 },
  { name: 'checks', run: 's=0; cp lab-before/ci-list.txt scripts/ci-list.mjs; rm -r scripts/drop-lab; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s', minutes: 5 },
  { name: 'units in src', run: 'node --test "src/**/*.test.mjs"', minutes: 15 },
  { name: 'units in test', run: 'cp lab-before/ci-list.txt scripts/ci-list.mjs; rm -r scripts/drop-lab; node --test "test/**/*.test.mjs"', minutes: 15 },
  { name: 'who owns the words', run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known', minutes: 15 },
  { name: 'panel 1 of 4', run: 'node --test --test-concurrency=3 scripts/dev-add-field-back.test.mjs scripts/dev-binding-name-phone.test.mjs scripts/dev-check-to-publish.test.mjs scripts/dev-delete-block.test.mjs scripts/dev-edit-note-words.test.mjs scripts/dev-error-words.test.mjs scripts/dev-form-group.test.mjs scripts/dev-heading-anchor-390-light.test.mjs scripts/dev-heading-anchor-removed-390-light.test.mjs scripts/dev-image-from-computer.test.mjs scripts/dev-inspector-edges.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-inspector-words.test.mjs scripts/dev-keyboard-move-top.test.mjs scripts/dev-large-text.test.mjs scripts/dev-long-words.test.mjs scripts/dev-m3-a11y-rsvp.test.mjs scripts/dev-mail-anchor-heading.test.mjs scripts/dev-missing-field-words.test.mjs scripts/dev-note-place.test.mjs scripts/dev-panel-add-focus.test.mjs scripts/dev-photo-detailed.test.mjs scripts/dev-photo-meanwhile.test.mjs scripts/dev-photo-words.test.mjs scripts/dev-preview-dock-room.test.mjs scripts/dev-proof-plain.test.mjs scripts/dev-publish-request.test.mjs scripts/dev-replace-sample-words.test.mjs scripts/dev-said-in-use.test.mjs scripts/dev-standalone-journeys.test.mjs scripts/dev-surface-show-field.test.mjs scripts/dev-tui-fit.test.mjs scripts/dev-unseen-image.test.mjs scripts/look-files.test.mjs', minutes: 15 },
  { name: 'panel 2 of 4', run: 'node --test --test-concurrency=3 scripts/dev-address-start.test.mjs scripts/dev-callout-follow-ups.test.mjs scripts/dev-chosen-handles.test.mjs scripts/dev-delete-rows.test.mjs scripts/dev-email-first.test.mjs scripts/dev-figure-caption.test.mjs scripts/dev-heading-anchor-1280-dark.test.mjs scripts/dev-heading-anchor-removed-1280-dark.test.mjs scripts/dev-heading-enter.test.mjs scripts/dev-inspector-apply.test.mjs scripts/dev-inspector-last-field.test.mjs scripts/dev-inspector-save-fails.test.mjs scripts/dev-keyboard-edit.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-layout-escape.test.mjs scripts/dev-m1-draft.test.mjs scripts/dev-m3-a11y-starter.test.mjs scripts/dev-mail-form-proof.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-photo-email.test.mjs scripts/dev-photo-replaced.test.mjs scripts/dev-picture-drop-edges.test.mjs scripts/dev-preview-dock-states.test.mjs scripts/dev-proof-quiet-edit.test.mjs scripts/dev-reader-type-scale.test.mjs scripts/dev-reset-block-focus.test.mjs scripts/dev-save-leave.test.mjs scripts/dev-starter-note.test.mjs scripts/dev-tall-block-top.test.mjs scripts/dev-tui-next-whole.test.mjs scripts/dev-view-still.test.mjs', minutes: 15 },
  { name: 'panel 3 of 4', run: 'node --test --test-concurrency=3 scripts/dev-bar-undo-reach.test.mjs scripts/dev-canvas-roving.test.mjs scripts/dev-chosen-hold.test.mjs scripts/dev-docked-tab.test.mjs scripts/dev-empty-page-held.test.mjs scripts/dev-first-visit.test.mjs scripts/dev-heading-anchor-1280-light.test.mjs scripts/dev-heading-anchor-removed-1280-light.test.mjs scripts/dev-hero-look.test.mjs scripts/dev-inspector-bound.test.mjs scripts/dev-inspector-list-apply.test.mjs scripts/dev-inspector-short-window.test.mjs scripts/dev-keyboard-journey.test.mjs scripts/dev-keyboard-resize-undo.test.mjs scripts/dev-layout-landed.test.mjs scripts/dev-m3-a11y-lamp.test.mjs scripts/dev-m4-perf.test.mjs scripts/dev-mail-preview.test.mjs scripts/dev-move-says-both.test.mjs scripts/dev-note-standing.test.mjs scripts/dev-panel-stays-put.test.mjs scripts/dev-photo-itself.test.mjs scripts/dev-photo-six.test.mjs scripts/dev-picture-drop.test.mjs scripts/dev-preview-sheet-focus.test.mjs scripts/dev-publish-focus.test.mjs scripts/dev-reflow-320.test.mjs scripts/dev-rich-paragraph.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-suggested-target.test.mjs scripts/dev-tap-outside.test.mjs scripts/dev-tui-pane-in-view.test.mjs scripts/dev-viewport-phone.test.mjs', minutes: 15 },
  { name: 'panel 4 of 4', run: 'node --test --test-concurrency=3 scripts/dev-beside-block-moves.test.mjs scripts/dev-canvas-text-phone.test.mjs scripts/dev-chosen-mark.test.mjs scripts/dev-draft-size.test.mjs scripts/dev-empty-page.test.mjs scripts/dev-focus-scroll.test.mjs scripts/dev-heading-anchor-390-dark.test.mjs scripts/dev-heading-anchor-removed-390-dark.test.mjs scripts/dev-history-reload-undo.test.mjs scripts/dev-inspector-collections.test.mjs scripts/dev-inspector-long-path.test.mjs scripts/dev-inspector-tall-field.test.mjs scripts/dev-keyboard-move-past.test.mjs scripts/dev-large-text-frame.test.mjs scripts/dev-link-header-layout.test.mjs scripts/dev-m3-a11y-newsletter.test.mjs scripts/dev-mail-alt-mailto.test.mjs scripts/dev-mail-relative-action.test.mjs scripts/dev-narrow-insets.test.mjs scripts/dev-palette-said.test.mjs scripts/dev-photo-answers.test.mjs scripts/dev-photo-late.test.mjs scripts/dev-photo-size.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-proof-note-show.test.mjs scripts/dev-publish-next-in-view.test.mjs scripts/dev-refused-image.test.mjs scripts/dev-rtl-words.test.mjs scripts/dev-scout7-finish.test.mjs scripts/dev-surface-arrows.test.mjs scripts/dev-top-block-moves.test.mjs scripts/dev-tui-width-stable.test.mjs scripts/dev-width-tools-text.test.mjs', minutes: 15 },
];
// Paths whose change needs the browser judge on a PR (the judge arrives in a later PR; until then nothing runs it).
export const JUDGE_PATHS = [/^src\//, /^feel\//, /^judge\//];

export function plan(changed) {
  const over = JOBS.filter((j) => !(j.minutes > 0 && j.minutes <= CAP));
  if (over.length) throw new Error(`over the ${CAP}-minute cap, shard them: ${over.map((j) => j.name).join(', ')}`);
  const names = JOBS.map((j) => j.name);
  if (new Set(names).size !== names.length) throw new Error('two jobs share a name');
  const judge = changed === null ? true : changed.some((p) => JUDGE_PATHS.some((re) => re.test(p)));
  return { matrix: { include: JOBS }, judge };
}

if (process.argv[1] && process.argv[1].endsWith('ci-list.mjs') && process.argv[2] === 'plan') {
  const file = process.argv[3];
  const data = file ? readFileSync(file, 'utf8') : null;
  const changed = data === null ? null : data.split(data.includes('\0') ? '\0' : '\n').filter(Boolean);
  const { matrix, judge } = plan(changed);
  const out = `matrix=${JSON.stringify(matrix)}\njudge=${judge}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
