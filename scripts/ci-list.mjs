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
const TEST_PLACES = [1, 2, 3, 1, 2, 3, 1, 2, 3, 4];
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
  // The places are filled by the times of runs on 23 December, so that they end about together, near 1,190 s. Move a
  // job when one place gets much longer than the others.
  // Under that cap fewer, longer jobs finish sooner, so checks and typecheck share one job (both always run).
  {
    name: CHECKS,
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
    place: 4,
  },
  // The test files in ten parts of about equal length (scripts/ci-tests.mjs), some 370 s each.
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
  // LAB: all that was red, and what the last mends touch.
  matrix.include = [{"name": "LAB words", "run": "AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known", "minutes": 15, "place": 1}, {"name": "LAB keys", "run": "node scripts/ci-tests.mjs files scripts/dev-keyboard-move-past.test.mjs scripts/dev-keyboard-move-words.test.mjs scripts/dev-keyboard-move-top.test.mjs scripts/dev-note-standing.test.mjs scripts/dev-reset-undo.test.mjs scripts/dev-reset-block-focus.test.mjs scripts/dev-inspector-apply.test.mjs scripts/dev-standalone-journeys.test.mjs scripts/dev-delete-block.test.mjs scripts/dev-focus-scroll.test.mjs", "minutes": 15, "place": 2}, {"name": "LAB panel", "run": "node scripts/ci-tests.mjs files scripts/dev-panel-add-focus.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-add-during-save.test.mjs scripts/dev-canvas-text-phone.test.mjs scripts/dev-binding-name.test.mjs scripts/dev-said-in-use.test.mjs scripts/dev-panel-away.test.mjs scripts/dev-chosen-hold.test.mjs scripts/dev-chosen-mark.test.mjs scripts/dev-inspector-reach.test.mjs", "minutes": 15, "place": 3}, {"name": "LAB rest", "run": "node scripts/ci-tests.mjs files src/element/bp-agility.test.mjs test/note-sentences.test.mjs test/one-click-letters.test.mjs test/new-page.test.mjs scripts/dev-note-sentences.test.mjs scripts/dev-one-click.test.mjs scripts/dev-block-handle.test.mjs scripts/dev-picture-drop-edges.test.mjs scripts/dev-chosen-handles.test.mjs", "minutes": 15, "place": 4}];
  const out = `matrix=${JSON.stringify(matrix)}\njudge=${judge}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
