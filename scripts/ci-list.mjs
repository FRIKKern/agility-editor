// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: "all of it on the last head", minutes: 15,
    run: "r=0; git fetch -q --depth=1 origin 806cb438d5ac1d880e1aa06892b18f064d059425; git checkout "
      + "-q FETCH_HEAD -- src/canvas/hands.js src/canvas/text-edit.js src/chrome/said-place.js src/"
      + "element/canvas-writing.js src/element/edit-hint.js; echo BEFORE; node --test --test-report"
      + "er=tap --test-concurrency=2 scripts/dev-not-taken.test.mjs src/element/not-taken.test.mjs "
      + "|| true; git checkout -q HEAD -- src; echo \"AFTER $(git diff HEAD --name-only | wc -l)\"; A"
      + "GILITY_EVIDENCE_DIR=after node --test --test-reporter=tap --test-concurrency=2 scripts/dev"
      + "-not-taken.test.mjs || r=1; echo PICTURES; tar cz after | base64 -w 4000; echo END-PICTURE"
      + "S; echo CHECKS; node scripts/check.mjs || r=1; echo TYPES; npx --no-install tsc -p jsconfi"
      + "g.json || r=1; echo UNITS; node --test --test-reporter=tap --test-concurrency=2 src/elemen"
      + "t/not-taken.test.mjs src/element/canvas-text-edit.test.mjs src/element/canvas-text-edit-ke"
      + "eps.test.mjs src/element/canvas-text-edit-input.test.mjs src/element/commit.test.mjs src/e"
      + "lement/article-writing.test.mjs src/element/heading-writing.test.mjs src/element/caption-a"
      + "ction.test.mjs src/element/continuous-writing.test.mjs src/element/empty-paragraph.test.mj"
      + "s src/element/write-while-saving.test.mjs src/element/writing-palette.test.mjs src/element"
      + "/edit-hint.test.mjs src/element/key-note-moved.test.mjs src/element/key-note-layout.test.m"
      + "js src/element/delete-block.test.mjs src/chrome/said-place.test.mjs src/chrome/said-answer"
      + ".test.mjs src/chrome/bar-said.test.mjs src/chrome/missing-field-notes.test.mjs test/note-s"
      + "entences.test.mjs test/sdk-unsaved.test.mjs test/paper-unsaved.test.mjs test/open-text-whi"
      + "le-saving.test.mjs || r=1; echo OWNER; AGILITY_EVIDENCE_DIR=evidence node scripts/text-own"
      + "er.mjs --known --only refused || r=1; echo NEIGHBOURS; node --test --test-reporter=tap --t"
      + "est-concurrency=2 scripts/dev-note-sentences.test.mjs scripts/dev-note-standing.test.mjs s"
      + "cripts/dev-note-place.test.mjs scripts/dev-tap-outside.test.mjs scripts/dev-said-in-use.te"
      + "st.mjs scripts/dev-edit-note-words.test.mjs scripts/dev-rtl-words.test.mjs scripts/dev-key"
      + "board-edit.test.mjs || r=1; exit $r" },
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
