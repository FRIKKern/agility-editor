// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: "the copy", minutes: 10,
    run: "node --test --test-reporter=tap --test-concurrency=2 src/chrome/unsaved-words.test.mjs src"
      + "/chrome/unsaved-fields.test.mjs src/chrome/unsaved-technical.test.mjs src/chrome/standalon"
      + "e-conflict.test.mjs src/chrome/standalone-conflict-edit.test.mjs src/chrome/empty-page-hel"
      + "d.test.mjs scripts/dev-copy-keeps-words.test.mjs scripts/dev-save-conflict.test.mjs script"
      + "s/dev-conflict-phone.test.mjs" },
  { name: "the copy, checks", minutes: 6,
    run: "s=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s" },
  { name: "both parts", minutes: 10,
    run: "git fetch -q --depth=1 origin load-asks-open-boxes; git checkout -q FETCH_HEAD -- src scri"
      + "pts test-support; r=0; node --test --test-reporter=tap --test-concurrency=2 src/chrome/uns"
      + "aved-words.test.mjs src/chrome/unsaved-fields.test.mjs src/chrome/unsaved-technical.test.m"
      + "js src/chrome/standalone-conflict.test.mjs src/chrome/standalone-conflict-edit.test.mjs sr"
      + "c/chrome/empty-page-held.test.mjs scripts/dev-copy-keeps-words.test.mjs scripts/dev-save-c"
      + "onflict.test.mjs scripts/dev-conflict-phone.test.mjs || r=1; node scripts/text-owner.mjs -"
      + "-only '^(Copy|Load)' || true; exit $r" },
  { name: "both parts, checks", minutes: 6,
    run: "git fetch -q --depth=1 origin load-asks-open-boxes; git checkout -q FETCH_HEAD -- src scri"
      + "pts test-support; s=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.jso"
      + "n || s=1; exit $s" },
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
