// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'checks', run: 'node scripts/check.mjs', minutes: 5 },
  // node --test outgrew four 5-minute shards on 2026-12-11: every test passed, but a shard was cancelled at the limit
  // (#499, #501, main 48873943411), and the slowest shard took up to 304 s. Six shards of 8 minutes: the slowest
  // shard's share of the work is about 250 s at worst, half the limit, and a hang still fails in 8 minutes.
  { name: 'tests 1 of 6', run: 'node --test --test-shard=1/6', minutes: 8 },
  { name: 'tests 2 of 6', run: 'node --test --test-shard=2/6', minutes: 8 },
  { name: 'tests 3 of 6', run: 'node --test --test-shard=3/6', minutes: 8 },
  { name: 'tests 4 of 6', run: 'node --test --test-shard=4/6', minutes: 8 },
  { name: 'tests 5 of 6', run: 'node --test --test-shard=5/6', minutes: 8 },
  { name: 'tests 6 of 6', run: 'node --test --test-shard=6/6', minutes: 8 },
  { name: 'typecheck', run: 'npx --no-install tsc -p jsconfig.json', minutes: 5 },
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
  const changed = file ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : null;
  const { matrix, judge } = plan(changed);
  const out = `matrix=${JSON.stringify(matrix)}\njudge=${judge}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}
