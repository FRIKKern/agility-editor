// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: "before and after", minutes: 12,
    run: "F='src/canvas/text-line.js src/chrome/layout.css'; T='node --test --test-reporter=tap scri"
      + "pts/dev-list-direction.test.mjs'; git fetch -q --depth=1 origin main; git checkout -q FETC"
      + "H_HEAD -- $F; echo BEFORE; AGILITY_EVIDENCE_DIR=before $T || true; git checkout -q HEAD --"
      + " $F; echo \"AFTER $(git diff HEAD --name-only | wc -l)\"; r=0; AGILITY_EVIDENCE_DIR=after $T"
      + " || r=1; for f in before/plain-*.png; do cmp $f after/${f#before/} && echo \"SAME $f\" || r="
      + "1; done; echo PICTURES; tar cz before after | base64 -w 4000; echo END-PICTURES; exit $r" },
  { name: "neighbours", minutes: 14,
    run: "node --test --test-reporter=tap --test-concurrency=2 test/text-line.test.mjs test/reader-a"
      + "rticle.test.mjs test/block-outline-contrast.test.mjs test/article-parity.test.mjs test/rea"
      + "der-heading-scale.test.mjs scripts/dev-left-edge.test.mjs scripts/dev-list-room.test.mjs s"
      + "cripts/dev-text-box-still.test.mjs scripts/dev-rtl-words.test.mjs" },
  { name: "repo checks", minutes: 6,
    run: "s=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s" },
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
