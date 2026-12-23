// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  // Who owns the author's words while the page saves, loads, undoes or changes size: red when a case is wrong that is
  // not listed in test-support/text-owner-today, or passes and is still listed.
  {
    name: 'who owns the words',
    run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known',
    minutes: 15,
  },
  // agility may hold 4 GitHub-hosted jobs at once, main included: pr.yml and main.yml run 2 of these at a time
  // (max-parallel: 2) and at most 2 runs go at once (held by hand; GitHub cannot cap runs without cancelling them).
  // Under that cap fewer, longer jobs finish sooner, so checks and typecheck share one job (both always run), and
  // node --test runs as eight shards. As six, on 22 December, main's shards took 352 to 616 s, and the heaviest was
  // stopped at the 12-minute limit with no test red: the files fall in other shards each time one is added. In all
  // they took about 3,350 s, so the mean of eight is about 420 s, and 585 s at the worst spread seen (1.39 times it).
  {
    name: 'checks',
    run: 's=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 5,
  },
  { name: 'tests 1 of 8', run: 'node --test --test-shard=1/8', minutes: 12 },
  { name: 'tests 2 of 8', run: 'node --test --test-shard=2/8', minutes: 12 },
  { name: 'tests 3 of 8', run: 'node --test --test-shard=3/8', minutes: 12 },
  { name: 'tests 4 of 8', run: 'node --test --test-shard=4/8', minutes: 12 },
  { name: 'tests 5 of 8', run: 'node --test --test-shard=5/8', minutes: 12 },
  { name: 'tests 6 of 8', run: 'node --test --test-shard=6/8', minutes: 12 },
  { name: 'tests 7 of 8', run: 'node --test --test-shard=7/8', minutes: 12 },
  { name: 'tests 8 of 8', run: 'node --test --test-shard=8/8', minutes: 12 },
  { name: 'M2.1 trace replay', run: 'node --test scripts/m2-traces.mjs', minutes: 5 },
  { name: 'M2.3 standalone captures', run: 'node --test scripts/m2-captures.mjs', minutes: 5 },
  { name: 'Fluid section box law', run: 'node --test scripts/dev-m2-fluid.mjs', minutes: 15 },
  // M4.3: next build and astro build of both starters against a stand-in Barkpark on 127.0.0.1, pages, redirects,
  // the sitemap, a drafts preview and both refusals (scripts/m4-starters-build.mjs). Pure Node, no browser.
  {
    name: 'M4.3 starter builds',
    run: 'npm --prefix starters/next ci --ignore-scripts --no-audit --no-fund'
      + ' && npm --prefix starters/astro ci --ignore-scripts --no-audit --no-fund'
      + ' && node scripts/m4-starters-build.mjs',
    minutes: 10,
  },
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
// LAB, never merge: the pictures alone. The last matrix written is the one that counts.
if (process.argv[1]?.endsWith('ci-list.mjs') && process.argv[2] === 'plan') {
  const include = ['1440 px', '390 px'].map((width, i) => ({ name: `phone order ${width}`, minutes: 15, place: i + 1,
    run: `bash scripts/lab-phone-order.sh '${width}'` }));
  const out = `matrix=${JSON.stringify({ include })}\njudge=false\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
