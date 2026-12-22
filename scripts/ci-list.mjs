// The one list of CI jobs. pr.yml and main.yml read their matrix from here, so adding a job never edits YAML.
// Each job: name, the command it runs, its time limit in minutes (15 at most: a longer job must shard).
//   node scripts/ci-list.mjs plan [<changed-files>]   writes matrix=<json> and judge=true|false to $GITHUB_OUTPUT
//                                                     (or prints them); no file list means main: everything runs
import { appendFileSync, readFileSync } from 'node:fs';

export const CAP = 15;
export const JOBS = [
  { name: 'texts and checks', minutes: 15,
    run: 's=0; node --test --test-reporter=tap src/element/article-writing.test.mjs src/element/continuous-writing.test.mjs src/element/caption-action.test.mjs src/element/commit.test.mjs src/element/heading-writing.test.mjs src/element/canvas-text-edit.test.mjs src/element/canvas-text-edit-keeps.test.mjs src/element/empty-paragraph.test.mjs src/element/canvas-text-edit-input.test.mjs src/element/embed-contract.test.mjs src/element/article-history-queue.test.mjs src/element/write-while-saving.test.mjs src/element/article-key-queue.test.mjs src/element/acceptor-orders.test.mjs test/acceptor-keeps-words.test.mjs || s=1; git fetch -q --depth=1 origin d4e477284440f66381ddd47ef78de5d1ab738967; git checkout -q -f d4e477284440f66381ddd47ef78de5d1ab738967; node scripts/check.mjs || s=1;'
      + ' npx --no-install tsc -p jsconfig.json || s=1; exit $s' },
  { name: 'the same tests on b1465d92, must be red', minutes: 15,
    run: 'mkdir k; cp test/acceptor-keeps-words.test.mjs src/element/acceptor-orders.test.mjs k; git fetch -q --depth=1 origin b1465d92c6774b160cf0b0ebc1972e2de47b5758; git checkout -q -f b1465d92c6774b160cf0b0ebc1972e2de47b5758; cp k/acceptor-keeps-words.test.mjs test; cp k/acceptor-orders.test.mjs src/element;'
      + ' node --test --test-reporter=tap test/acceptor-keeps-words.test.mjs; ORDERS=300 node --test --test-reporter=tap src/element/acceptor-orders.test.mjs' },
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
