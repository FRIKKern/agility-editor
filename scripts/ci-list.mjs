// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'checks', run: `s=0; node scripts/check.mjs || s=1; npx --no-install tsc -p jsconfig.json || s=1; exit $s`, minutes: 15 },
  { name: 'named', run: `node --test test/field-words.test.mjs test/field-words-stop.test.mjs test/field-words-seen.test.mjs scripts/dev-field-words.test.mjs scripts/dev-field-words-press.test.mjs scripts/dev-check-filled.test.mjs src/element/field-flow.test.mjs src/chrome/binding-mount.test.mjs src/chrome/binding-panel.test.mjs src/chrome/binding-panel-name.test.mjs src/chrome/binding-add-back.test.mjs src/chrome/binding-add-back-name.test.mjs scripts/dev-add-field-back.test.mjs scripts/dev-bound-figure.test.mjs scripts/dev-scout5-nits.test.mjs scripts/dev-surface-show-field.test.mjs scripts/dev-place-fields.test.mjs test/sdk-paper.test.mjs scripts/dev-heading-anchor-1280-dark.test.mjs scripts/dev-heading-anchor-1280-light.test.mjs scripts/dev-heading-anchor-390-dark.test.mjs scripts/dev-heading-anchor-390-light.test.mjs scripts/dev-heading-anchor-removed-1280-light.test.mjs scripts/dev-heading-anchor-removed-390-light.test.mjs scripts/dev-mail-anchor-heading.test.mjs scripts/dev-unseen-image.test.mjs scripts/live-anchor.test.mjs src/chrome/block-inspector-anchor.test.mjs src/chrome/block-inspector-place.test.mjs src/chrome/proof-unseen-image.test.mjs src/chrome/surface-switch-canvas.test.mjs src/chrome/surface-switch.test.mjs`, minutes: 15 },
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
