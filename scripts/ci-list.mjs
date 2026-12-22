// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'the panel and the form', run: 'sh scripts/lab.sh ways', minutes: 15 },
  { name: 'as it was reviewed', run: 'sh scripts/lab.sh before', minutes: 15 },
  { name: 'the proof', run: 'sh scripts/lab.sh proof', minutes: 15 },
  {
    name: 'who owns the words',
    run: 's=0; AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known || s=1;'
      + ' node --test test/text-owner-list.test.mjs test/text-owner-words.test.mjs || s=1;'
      + ' node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s',
    minutes: 15,
  },
  {
    name: 'the same with the CPU loaded',
    run: 'p=; for i in $(seq $(nproc)); do (while :; do :; done) & p="$p $!"; done; s=0;'
      + ' AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known || s=1; kill $p; exit $s',
    minutes: 15,
  },
  { name: 'what stands near', run: 'sh scripts/lab.sh near', minutes: 15 },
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
