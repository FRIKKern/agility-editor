// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'the proof', run: 'node --test --test-reporter=tap scripts/text-owner-proof.mjs', minutes: 15 },
  { name: 'who owns the words', run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known', minutes: 15 },
  { name: 'publish, Paper, SDK and checks', minutes: 15,
    run: 'git fetch -q --depth=1 origin fcabc37b614863c8b346740afe48cebfc8b7e0c4; git checkout -q -f fcabc37b614863c8b346740afe48cebfc8b7e0c4; s=0; node --test test/publish*.test.mjs test/open-published*.test.mjs test/paper-*.test.mjs test/sdk-*.test.mjs'
      + ' test/save-turns*.test.mjs test/undo-reload*.test.mjs || s=1; node scripts/check.mjs || s=1;'
      + ' npx --no-install tsc -p jsconfig.json || s=1; echo ======; git fetch -q --depth=1 origin 5d22e34c09cb70966cb27e4cafcb397e4619400d; git checkout -q -f 5d22e34c09cb70966cb27e4cafcb397e4619400d; node scripts/check.mjs || s=1;'
      + ' node --test test/check*.test.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s' },
  { name: 'letters, then the new cases without the change, must be red', minutes: 15,
    run: 'node --test --test-reporter=tap scripts/embed-letters.mjs; echo ======; cp test-support/text-owner-host.mjs /tmp/h.mjs;'
      + ' git fetch -q --depth=1 origin main; git checkout -q -f FETCH_HEAD; cp /tmp/h.mjs test-support/text-owner-host.mjs;'
      + ' node scripts/text-owner.mjs --only "an app that saves after|a save fails while"' },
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
