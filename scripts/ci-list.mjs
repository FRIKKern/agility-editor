// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  {
    "name": "lab main",
    "run": "for f in article-flow article-order frames pointer roving; do cp main-src/$f.js src/canvas/$f.js; done; cp main-src/article-keys.js src/element/article-keys.js; rm src/canvas/article-said.js src/element/choose-blocks.js; export AGILITY_PART_SHOTS=shots; s=0; node --test --test-concurrency=2 src/element/article-move-part.test.mjs src/element/article-choose.test.mjs scripts/dev-move-a-part.test.mjs || s=1; for f in shots/*.jpg; do echo \"SHOT $f\"; base64 -w 4000 $f; done; echo SHOTEND; exit $s",
    "minutes": 12
  },
  {
    "name": "lab new",
    "run": "rm -rf main-src; export AGILITY_PART_SHOTS=shots; s=0; node --test --test-concurrency=2 src/element/article-move-part.test.mjs src/element/article-choose.test.mjs scripts/dev-move-a-part.test.mjs || s=1; for f in shots/*.jpg; do echo \"SHOT $f\"; base64 -w 4000 $f; done; echo SHOTEND; node --test --test-concurrency=2 src/element/article-*.test.mjs src/element/keyboard*.test.mjs src/element/group-gestures.test.mjs src/element/bp-agility-multiselect.test.mjs src/element/bp-agility-pointer.test.mjs src/canvas/pointer.test.mjs src/canvas/roving*.test.mjs test/article-*.test.mjs scripts/dev-article-order.test.mjs scripts/dev-canvas-roving.test.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; git checkout -q HEAD -- main-src; rm -rf main-src shots; node scripts/check.mjs || s=1; exit $s",
    "minutes": 15
  }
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
