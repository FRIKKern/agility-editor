// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: "shared cases, formatted box", minutes: 15,
    run: "AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known --box rich" },
  { name: "shared cases, as main", minutes: 15,
    run: "AGILITY_EVIDENCE_DIR=evidence node scripts/text-owner.mjs --known" },
  { name: "the formatted box", minutes: 15,
    run: "AGILITY_EVIDENCE_DIR=evidence node --test --test-reporter=tap --test-concurrency=3 $(ls scripts/dev-rich-*.test.mjs) scripts/dev-link-field.test.mjs $(ls src/element/rich-paragraph*.test.mjs) src/element/paragraph-form-kept.test.mjs src/element/paper-editor-missing.test.mjs test/rich-paragraph-leave.test.mjs src/model/editor-runs.test.mjs src/model/kept-runs.test.mjs" },
  { name: "neighbours", minutes: 12,
    run: "node --test --test-reporter=tap --test-concurrency=3 test/part-while-saving.test.mjs src/element/article-move-part.test.mjs src/element/key-note-layout.test.mjs src/element/canvas-text-edit.test.mjs src/element/controller.test.mjs test/text-owner-list.test.mjs scripts/dev-left-edge.test.mjs scripts/dev-text-box-still.test.mjs scripts/dev-panel-add.test.mjs scripts/dev-move-a-part.test.mjs scripts/dev-address-start.test.mjs scripts/dev-slow-save.test.mjs" },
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
