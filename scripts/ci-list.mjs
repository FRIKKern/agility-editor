// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard), its place.
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything is planned
// A draft (DRAFT=true) gets `checks` and the tests near its change, under names of their own; where those can't be
// told, it gets the whole list (scripts/ci-near.mjs).
import { appendFileSync, readFileSync } from 'node:fs';
import { deal, readTimes } from './ci-tests.mjs';

export const CAP = 15;
export const PLACES = Array.from({ length: 16 }, (_, i) => i + 1);
const PARTS = 14;
const CHECKS = 'checks';
export const JOBS = [
  // Who owns the author's words while the page saves, loads, undoes or changes size: red when a case is wrong that is
  // not listed in test-support/text-owner-today, or passes and is still listed.
  {
    name: 'who owns the words',
    run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known',
    minutes: 15,
    place: 15,
  },
  // agility may hold 16 GitHub-hosted jobs at once, main included. So each job has one of sixteen places, and a place
  // runs one job at a time, whichever run it belongs to (the concurrency group in pr.yml and main.yml). plan and gate,
  // some seconds each, have none, and a pull request into a branch with older workflow files runs beside the sixteen.
  // Each part of the tests has a place of its own, and the other jobs share the last two, by the times of runs on 24
  // December so that both take about equally long. Move a job when one of the two gets much longer than the other.
  // Under that cap fewer, longer jobs finish sooner, so checks and typecheck share one job (both always run).
  {
    name: CHECKS,
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
    place: 15,
  },
  // The test files in fourteen parts of about equal length (scripts/ci-tests.mjs), some 8 minutes each.
  ...Array.from({ length: PARTS }, (_, i) => ({
    name: `tests ${i + 1} of ${PARTS}`,
    run: `node scripts/ci-tests.mjs ${i + 1}/${PARTS}`,
    minutes: 12,
    place: i + 1,
  })),
  { name: 'M2.1 trace replay', run: 'node --test scripts/m2-traces.mjs', minutes: 5, place: 16 },
  { name: 'M2.3 standalone captures', run: 'node --test scripts/m2-captures.mjs', minutes: 5, place: 15 },
  { name: 'Fluid section box law', run: 'node --test scripts/dev-m2-fluid.mjs', minutes: 15, place: 16 },
  // M4.3: next build and astro build of both starters against a stand-in Barkpark on 127.0.0.1, pages, redirects,
  // the sitemap, a drafts preview and both refusals (scripts/m4-starters-build.mjs). Pure Node, no browser.
  {
    name: 'M4.3 starter builds',
    run: 'npm --prefix starters/next ci --ignore-scripts --no-audit --no-fund'
      + ' && npm --prefix starters/astro ci --ignore-scripts --no-audit --no-fund'
      + ' && node scripts/m4-starters-build.mjs',
    minutes: 10,
    place: 16,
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

// This draft only, never merged: the browser tests that the last commit changes, and those nearest to what it mends.
const ONLY = ['bar-undo-reach', 'check-done', 'conflict-phone', 'large-text', 'publish-pair', 'save-conflict',
  'top-row', 'top-row-under'].map((name) => `scripts/dev-${name}.test.mjs`);
const NODE = 'AGILITY_EVIDENCE_DIR=evidence node --test --test-name-pattern=';
/** Pictures, printed as text at the end: a run keeps no files. */
const PICTURES = { name: 'pictures of the row', minutes: 5, place: 4, run: 'mkdir -p evidence; '
  + `${NODE}"at (390|768) 32 px Show result" scripts/dev-check-done.test.mjs; s=$?; `
  + `${NODE}"an edit after a Redo" scripts/dev-conflict-phone.test.mjs || s=1; `
  + 'for f in evidence/check-done-next-*.png evidence/02-load-*.png; do echo "picture $f"; '
  + 'base64 -w 1000 "$f"; echo "end of $f"; done; exit $s' };
/** Green when the test of the question's two answers is red without its mend. */
const WITHOUT = { name: 'red without the mend', minutes: 5, place: 5, run:
  "sed -i 's/:not(ui-dialog \\*)//' src/chrome/writing-page.css; git diff --stat; "
  + '! node --test --test-name-pattern="an edit after a Redo" scripts/dev-conflict-phone.test.mjs' };

if (process.argv[1] && process.argv[1].endsWith('ci-list.mjs') && process.argv[2] === 'plan') {
  const file = process.argv[3];
  const data = file ? readFileSync(file, 'utf8') : null;
  const changed = data === null ? null : data.split(data.includes('\0') ? '\0' : '\n').filter(Boolean);
  const draft = process.env.DRAFT === 'true' && changed;
  const { matrix, judge } = plan(changed, draft ? { parts: deal(ONLY, readTimes(), 2), own: [] } : null);
  if (draft) matrix.include.push(PICTURES, WITHOUT);
  const out = `matrix=${JSON.stringify(matrix)}\njudge=${judge}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
