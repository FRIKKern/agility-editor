// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'drop lab', run: 'sh scripts/drop-lab/run.sh', minutes: 15 },
  { name: 'checks', run: 's=0; cp lab-before/ci-list.txt scripts/ci-list.mjs; rm -r scripts/drop-lab; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s', minutes: 5 },
  { name: 'units in src', run: 'node --test "src/**/*.test.mjs"', minutes: 15 },
  { name: 'units in test', run: 'cp lab-before/ci-list.txt scripts/ci-list.mjs; rm -r scripts/drop-lab; node --test "test/**/*.test.mjs"', minutes: 15 },
  { name: 'who owns the words', run: 'AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known', minutes: 15 },
  { name: 'panel 1 of 1', run: 'node --test --test-concurrency=3 scripts/dev-error-words.test.mjs scripts/dev-inspector-edges.test.mjs scripts/dev-inspector-reach.test.mjs scripts/dev-m3-a11y-starter.test.mjs scripts/dev-m3-a11y-lamp.test.mjs scripts/dev-m3-a11y-newsletter.test.mjs scripts/dev-m3-a11y-rsvp.test.mjs scripts/dev-panel-add-focus.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-picture-drop-edges.test.mjs scripts/dev-picture-drop.test.mjs scripts/dev-save-leave.test.mjs scripts/dev-preview-sheet-focus.test.mjs scripts/dev-suggested-target.test.mjs scripts/dev-viewport-phone.test.mjs scripts/dev-chosen-mark.test.mjs scripts/dev-width-tools-text.test.mjs', minutes: 15 },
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
