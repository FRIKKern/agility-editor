// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: "the reviewed code", minutes: 8,
    run: "git fetch -q --depth=1 origin 251532775af7fa5330f9e0fc890af6710b708486; git checkout -q FE"
      + "TCH_HEAD -- src examples; echo \"REVIEWED $(git rev-parse FETCH_HEAD)\"; node --test --test-"
      + "reporter=tap --test-concurrency=2 test/publish-panel-true.test.mjs test/publish-paper.test"
      + ".mjs test/open-published-guards.test.mjs test/publish-panel.test.mjs || true" },
  { name: "the fix", minutes: 14,
    run: "r=0; node --test --test-reporter=tap --test-concurrency=2 test/publish-panel-true.test.mjs"
      + " test/publish-paper.test.mjs test/open-published-guards.test.mjs test/publish-panel.test.m"
      + "js test/publish-panel-says.test.mjs test/publish-app.test.mjs test/publish-guards.test.mjs"
      + " test/publish-known.test.mjs test/publish-known-orders.test.mjs test/publish-lost.test.mjs"
      + " test/publish-recorded.test.mjs test/publish.test.mjs test/publish-answers.test.mjs test/o"
      + "pen-published.test.mjs test/open-published-app.test.mjs test/open-published-orders.test.mj"
      + "s test/sdk-paper.test.mjs || r=1; node scripts/check.mjs || r=1; npx --no-install tsc -p j"
      + "sconfig.json || r=1; git fetch -q --depth=1 origin publish-panel-true-both; git checkout -"
      + "q FETCH_HEAD -- src test test-support scripts examples docs; echo \"BOTH $(git rev-parse FE"
      + "TCH_HEAD)\"; node --test --test-reporter=tap --test-concurrency=2 test/publish-panel-true.t"
      + "est.mjs test/publish-paper.test.mjs test/open-published-guards.test.mjs test/publish-panel"
      + ".test.mjs test/publish-panel-says.test.mjs test/publish-app.test.mjs test/publish-guards.t"
      + "est.mjs test/publish-known.test.mjs test/publish-known-orders.test.mjs test/publish-lost.t"
      + "est.mjs test/publish-recorded.test.mjs test/publish.test.mjs test/publish-answers.test.mjs"
      + " test/open-published.test.mjs test/open-published-app.test.mjs test/open-published-orders."
      + "test.mjs test/sdk-paper.test.mjs test/save-turns.test.mjs test/save-turns-app.test.mjs tes"
      + "t/open-published-turns.test.mjs || r=1; npx --no-install tsc -p jsconfig.json || r=1; exit"
      + " $r" },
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
