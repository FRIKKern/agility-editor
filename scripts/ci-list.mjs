// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard), and about how
// many seconds it takes, the start of its machine included. By those the plan gives it a place (scripts/ci-places.mjs).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything is planned
// A draft (DRAFT=true) gets `checks` and the tests near its change, under names of their own; where those can't be
// told, it gets the whole list (scripts/ci-near.mjs).
import { appendFileSync, readFileSync } from 'node:fs';
import { nearParts } from './ci-near.mjs';
import { PLACES, get, seat, underWay, untilFree } from './ci-places.mjs';

export const CAP = 15;
const PARTS = 13;
const CHECKS = 'checks';
const DRAFT = 160;
export const JOBS = [
  // Who owns the author's words while the page saves, loads, undoes or changes size: red when a case is wrong that is
  // not listed in test-support/text-owner-today, or passes and is still listed. Every second case in each job.
  ...[1, 2].map((part) => ({
    name: `who owns the words ${part} of 2`,
    run: `AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known --part ${part}/2`,
    minutes: 15,
    seconds: 200,
  })),
  // There are only so many places, so checks and typecheck share one job (both always run).
  {
    name: CHECKS,
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
    seconds: 60,
  },
  // The test files in thirteen parts of about equal length (scripts/ci-tests.mjs), some 6 minutes each.
  ...Array.from({ length: PARTS }, (_, i) => ({
    name: `tests ${i + 1} of ${PARTS}`,
    run: `node scripts/ci-tests.mjs ${i + 1}/${PARTS}`,
    minutes: 15,
    seconds: 330,
  })),
  { name: 'M2.1 trace replay', run: 'node --test scripts/m2-traces.mjs', minutes: 5, seconds: 10 },
  { name: 'M2.3 standalone captures', run: 'node --test scripts/m2-captures.mjs', minutes: 5, seconds: 25 },
  { name: 'Fluid section box law', run: 'node --test scripts/dev-m2-fluid.mjs', minutes: 15, seconds: 250 },
  // M4.3: next build and astro build of both starters against a stand-in Barkpark on 127.0.0.1, pages, redirects,
  // the sitemap, a drafts preview and both refusals (scripts/m4-starters-build.mjs). Pure Node, no browser.
  {
    name: 'M4.3 starter builds',
    run: 'npm --prefix starters/next ci --ignore-scripts --no-audit --no-fund'
      + ' && npm --prefix starters/astro ci --ignore-scripts --no-audit --no-fund'
      + ' && node scripts/m4-starters-build.mjs',
    minutes: 10,
    seconds: 55,
  },
];
// Paths whose change needs the browser judge on a PR (the judge arrives in a later PR; until then nothing runs it).
export const JUDGE_PATHS = [/^src\//, /^feel\//, /^judge\//];

/** @param {string[] | null} changed
 * @param {{ parts: string[][], own: string[] } | null} [near] a draft's test files in parts, and its listed jobs */
export function plan(changed, near = null) {
  const over = JOBS.filter((j) => !(j.minutes > 0 && j.minutes <= CAP));
  if (over.length) throw new Error(`over the ${CAP}-minute cap, shard them: ${over.map((j) => j.name).join(', ')}`);
  const odd = JOBS.filter((j) => !(j.seconds > 0));
  if (odd.length) throw new Error(`without the seconds it takes: ${odd.map((j) => j.name).join(', ')}`);
  const names = JOBS.map((j) => j.name);
  if (new Set(names).size !== names.length) throw new Error('two jobs share a name');
  const judge = changed === null ? true : changed.some((p) => JUDGE_PATHS.some((re) => re.test(p)));
  if (!near) return { matrix: { include: JOBS }, judge };
  const tests = near.parts.map((files, i) => ({
    name: `draft tests ${i + 1} of ${near.parts.length}`,
    run: `node scripts/ci-tests.mjs files ${files.join(' ')}`,
    minutes: 12,
    seconds: DRAFT,
  }));
  return { matrix: { include: [...JOBS.filter((j) => [CHECKS, ...near.own].includes(j.name)), ...tests] }, judge };
}

/** How long a job takes that another run has, by its name; one this list doesn't know is taken for a long one.
 * @param {string} name */
export const secondsOf = (name) => JOBS.find((job) => job.name === name)?.seconds
  ?? (name.startsWith('draft tests ') ? DRAFT : Math.max(...JOBS.map((job) => job.seconds)));

if (process.argv[1]?.endsWith('ci-list.mjs') && process.argv[2] === 'plan') {
  const file = process.argv[3], { DRAFT: isDraft, GH_TOKEN, GITHUB_OUTPUT, GITHUB_RUN_ID } = process.env;
  const data = file ? readFileSync(file, 'utf8') : null;
  const changed = data === null ? null : data.split(data.includes('\0') ? '\0' : '\n').filter(Boolean);
  const { matrix, judge } = plan(changed, isDraft === 'true' && changed ? nearParts(changed, JOBS) : null);
  let free = Array(PLACES).fill(0);
  try {
    if (GH_TOKEN) free = untilFree(await underWay(get, Number(GITHUB_RUN_ID)), secondsOf);
  } catch (error) { console.error(`The places are chosen without knowing what runs: ${error.message}.`); }
  const include = seat(matrix.include, free, Number(GITHUB_RUN_ID ?? 0) % PLACES);
  console.error(`Seconds until each place is free: ${free.map(Math.round).join(' ')}.`);
  const out = `matrix=${JSON.stringify({ include })}\njudge=${judge}\n`;
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
