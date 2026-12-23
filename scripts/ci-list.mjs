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
  { name: 'lab: near tests', run: 'node --test --test-concurrency=3 src/chrome/block-inspector-lock.test.mjs src/chrome/held-words.test.mjs test/told-and-kept.test.mjs src/chrome/standalone-conflict.test.mjs src/chrome/standalone-conflict-edit.test.mjs src/chrome/standalone-conflict-reset.test.mjs src/chrome/lost-words.test.mjs src/chrome/unsaved-words.test.mjs src/chrome/unsaved-fields.test.mjs src/chrome/unsaved-technical.test.mjs src/chrome/block-inspector.test.mjs src/chrome/block-inspector-row.test.mjs src/chrome/block-inspector-words.test.mjs src/chrome/block-inspector-apply.test.mjs src/chrome/block-inspector-tab-apply.test.mjs src/chrome/block-inspector-save-wait.test.mjs src/chrome/block-inspector-collections.test.mjs src/chrome/block-inspector-bound.test.mjs src/chrome/list-inspector-apply.test.mjs src/chrome/form-questions.test.mjs src/chrome/panel-line.test.mjs src/chrome/panel-line-words.test.mjs src/chrome/place-escape.test.mjs src/chrome/place-landed.test.mjs src/chrome/standalone-leave.test.mjs src/chrome/said-place.test.mjs src/element/controller.test.mjs src/element/controller-reentry.test.mjs src/element/key-note-layout.test.mjs src/element/key-note-moved.test.mjs src/element/bp-agility.test.mjs src/element/bp-agility-reentry.test.mjs src/element/undo-said.test.mjs test/sdk-unsaved.test.mjs test/paper-unsaved.test.mjs test/edit-paragraph-keeps.test.mjs test/no-letter-lost.test.mjs test/text-owner-proofs.test.mjs test/text-owner-list.test.mjs test/text-owner-words.test.mjs scripts/dev-save-conflict.test.mjs scripts/dev-copy-keeps-words.test.mjs', minutes: 12, place: 1 },
  { name: 'lab: proofs', run: 'node --test scripts/text-owner-proof.mjs', minutes: 15, place: 2 },
];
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
