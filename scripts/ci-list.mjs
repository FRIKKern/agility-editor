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
  { name: 'drop lab 1', run: 'sh scripts/drop-lab/run1.sh', minutes: 15, place: 1 },
  { name: 'drop lab 2', run: 'sh scripts/drop-lab/run2.sh', minutes: 15, place: 2 },
  { name: 'drop lab 3', run: 'sh scripts/drop-lab/run3.sh', minutes: 15, place: 3 },
  { name: 'drop lab 4', run: 'sh scripts/drop-lab/run4.sh', minutes: 15, place: 4 },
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
