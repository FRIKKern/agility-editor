// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: "as reviewed", minutes: 8,
    run: "git fetch -q --depth=1 origin a0445a8c9d735805c061cc740536066ca8ef241d; git checkout -q FETCH_HEAD -- src/canvas; AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=2 scripts/dev-rich-open.test.mjs src/element/rich-paragraph-aids.test.mjs" },
  { name: "with the changes", minutes: 12,
    run: "AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=2 scripts/dev-rich-open.test.mjs src/element/rich-paragraph-aids.test.mjs src/element/rich-paragraph.test.mjs scripts/dev-rich-writing.test.mjs scripts/dev-rich-paste.test.mjs" },
  { name: "checks", minutes: 6,
    run: "git fetch -q --depth=1 origin o1-ag-rich-canvas-02-wip; git checkout -q FETCH_HEAD -- scripts/ci-list.mjs; s=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s" },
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
