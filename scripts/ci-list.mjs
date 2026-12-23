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
JOBS.splice(0, JOBS.length,
  { name: 'who owns the words', run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known', minutes: 15,
    place: 4 },
  { name: 'the cases can fail', run: 'node --test scripts/text-owner-proof.mjs', minutes: 15, place: 1 },
  { name: 'near tests', run: 'node scripts/ci-tests.mjs files src/canvas/pointer.test.mjs src/chrome/block-inspector-anchor.test.mjs src/chrome/block-inspector-apply.test.mjs src/chrome/block-inspector-bound.test.mjs src/chrome/block-inspector-collections.test.mjs src/chrome/block-inspector-column.test.mjs src/chrome/block-inspector-embedded.test.mjs src/chrome/block-inspector-file.test.mjs src/chrome/block-inspector-link.test.mjs src/chrome/block-inspector-place.test.mjs src/chrome/block-inspector-row.test.mjs src/chrome/block-inspector-save-wait.test.mjs src/chrome/block-inspector-tab-apply.test.mjs src/chrome/block-inspector-words.test.mjs src/chrome/block-inspector.test.mjs src/chrome/empty-page-held.test.mjs src/chrome/empty-page-start.test.mjs src/chrome/field-ledger.test.mjs src/chrome/form-questions.test.mjs src/chrome/inspector-sheet-room.test.mjs src/chrome/list-inspector-apply.test.mjs src/chrome/panel-away-drag.test.mjs src/chrome/panel-away-focus.test.mjs src/chrome/panel-away.test.mjs src/chrome/panel-line-words.test.mjs src/chrome/panel-line.test.mjs src/chrome/panel-move.test.mjs src/chrome/picture-words.test.mjs src/chrome/place-escape.test.mjs src/chrome/place-inspector.test.mjs src/chrome/place-landed.test.mjs src/chrome/press-stays.test.mjs src/chrome/proof-headline-surfaces.test.mjs src/chrome/said-answer.test.mjs src/chrome/said-place.test.mjs src/chrome/shell-shapes.test.mjs src/chrome/standalone-check-words.test.mjs src/chrome/standalone-conflict-edit.test.mjs src/chrome/standalone-conflict-reset.test.mjs src/chrome/standalone-conflict.test.mjs src/chrome/standalone-first-frame.test.mjs src/chrome/standalone-first-load.test.mjs src/chrome/standalone-leave.test.mjs src/chrome/standalone-publish.test.mjs src/chrome/standalone-reset-empty.test.mjs src/chrome/standalone-reset.test.mjs src/chrome/standalone-shell-save.test.mjs src/chrome/standalone-shell-size.test.mjs src/chrome/standalone-shell.test.mjs src/chrome/standalone-undo-note.test.mjs src/chrome/tall-block-top.test.mjs src/chrome/web-summary.test.mjs src/chrome/when-idle.test.mjs src/element/article-halves.test.mjs src/element/canvas-input-roving.test.mjs src/element/field-flow.test.mjs src/element/palette-while-saving.test.mjs src/element/write-while-saving.test.mjs test/block-handle.test.mjs test/caret-certain.test.mjs test/caret-stays.test.mjs test/edit-paragraph-keeps.test.mjs test/field-under-press.test.mjs test/late-while-saving.test.mjs test/m3-layout-pin-reset.test.mjs test/new-page.test.mjs test/no-letter-lost.test.mjs test/note-sentences.test.mjs test/one-click-letters.test.mjs test/open-text-while-saving.test.mjs test/own-marks-while-saving.test.mjs test/part-while-saving.test.mjs test/press-after-field.test.mjs test/publish-why.test.mjs test/reset-keeps-words.test.mjs test/standalone-refused.test.mjs test/step-under-press.test.mjs test/steps-while-saving.test.mjs test/text-owner-list.test.mjs test/text-owner-proofs.test.mjs test/text-owner-rest.test.mjs test/undo-first-letters.test.mjs test/undo-open-text.test.mjs test/undo-under-heading.test.mjs test/ways-out.test.mjs test/write-on-below.test.mjs', minutes: 12, place: 2 },
  { name: 'near tests in Chrome', run: 'node scripts/ci-tests.mjs files scripts/dev-block-handle.test.mjs scripts/dev-edit-paragraph.test.mjs scripts/dev-inspector-apply.test.mjs scripts/dev-inspector-bound.test.mjs scripts/dev-inspector-list-apply.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-layout-escape.test.mjs scripts/dev-layout-landed.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-note-standing.test.mjs scripts/dev-one-click.test.mjs scripts/dev-panel-stays-put.test.mjs scripts/dev-place-fields.test.mjs scripts/dev-press-after-field.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-safe-moves.test.mjs scripts/dev-said-in-use.test.mjs scripts/dev-said-together.test.mjs scripts/dev-undo-note.test.mjs test/undo-storage-note.test.mjs', minutes: 15, place: 3 });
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
