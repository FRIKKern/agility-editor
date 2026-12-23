// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard), its place.
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything is planned
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const PLACES = [1, 2, 3, 4];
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
  // The places are filled by the times of a run on 23 December, so that they end about together: 1,198, 1,103, 1,256
  // and 1,237 s of 4,794. Move a job when one place gets much longer than the others.
  // Under that cap fewer, longer jobs finish sooner, so checks and typecheck share one job (both always run), and
  // node --test runs as eight shards. As six, on 22 December, main's shards took 352 to 616 s, and the heaviest was
  // stopped at the 12-minute limit with no test red: the files fall in other shards each time one is added. In all
  // they took about 3,350 s, so the mean of eight is about 420 s, and 585 s at the worst spread seen (1.39 times it).
  {
    name: 'checks',
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
    place: 1,
  },
  { name: 'tests 1 of 8', run: 'node --test --test-shard=1/8', minutes: 12, place: 2 },
  { name: 'tests 2 of 8', run: 'node --test --test-shard=2/8', minutes: 12, place: 1 },
  { name: 'tests 3 of 8', run: 'node --test --test-shard=3/8', minutes: 12, place: 4 },
  { name: 'tests 4 of 8', run: 'node --test --test-shard=4/8', minutes: 12, place: 3 },
  { name: 'tests 5 of 8', run: 'node --test --test-shard=5/8', minutes: 12, place: 2 },
  { name: 'tests 6 of 8', run: 'node --test --test-shard=6/8', minutes: 12, place: 3 },
  { name: 'tests 7 of 8', run: 'node --test --test-shard=7/8', minutes: 12, place: 3 },
  { name: 'tests 8 of 8', run: 'node --test --test-shard=8/8', minutes: 12, place: 1 },
  { name: 'M2.1 trace replay', run: 'node --test scripts/m2-traces.mjs', minutes: 5, place: 2 },
  { name: 'M2.3 standalone captures', run: 'node --test scripts/m2-captures.mjs', minutes: 5, place: 1 },
  { name: 'Fluid section box law', run: 'node --test scripts/dev-m2-fluid.mjs', minutes: 15, place: 4 },
  // M4.3: next build and astro build of both starters against a stand-in Barkpark on 127.0.0.1, pages, redirects,
  // the sitemap, a drafts preview and both refusals (scripts/m4-starters-build.mjs). Pure Node, no browser.
  {
    name: 'M4.3 starter builds',
    run: 'npm --prefix starters/next ci --ignore-scripts --no-audit --no-fund'
      + ' && npm --prefix starters/astro ci --ignore-scripts --no-audit --no-fund'
      + ' && node scripts/m4-starters-build.mjs',
    minutes: 10,
    place: 2,
  },
];
// Paths whose change needs the browser judge on a PR (the judge arrives in a later PR; until then nothing runs it).
export const JUDGE_PATHS = [/^src\//, /^feel\//, /^judge\//];

export function plan(changed) {
  const over = JOBS.filter((j) => !(j.minutes > 0 && j.minutes <= CAP));
  if (over.length) throw new Error(`over the ${CAP}-minute cap, shard them: ${over.map((j) => j.name).join(', ')}`);
  const lost = JOBS.filter((j) => !PLACES.includes(j.place));
  if (lost.length) throw new Error(`in none of the ${PLACES.length} places: ${lost.map((j) => j.name).join(', ')}`);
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
