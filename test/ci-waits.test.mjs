// The files that mostly wait for a clock (scripts/ci-waits.json): a part runs them one at a time beside the others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { testFiles, WAITS, wall } from '../scripts/ci-tests.mjs';

const [one, two] = WAITS;
/** Runs these files as a part does, in a folder of their own.
 * @param {import('node:test').TestContext} t @param {Record<string, string>} tree */
function run(t, tree) {
  const root = mkdtempSync(join(tmpdir(), 'ci-waits-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(tree)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return spawnSync(process.execPath, [join(process.cwd(), 'scripts/ci-tests.mjs'), 'files', ...Object.keys(tree)],
    { cwd: root, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
}
const PASS = "import { test } from 'node:test'; test('a', () => {});", RED = 'throw new Error("red");';
const HEAD = `import { existsSync, rmSync, writeFileSync } from 'node:fs'; import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
const until = async (file) => { for (let i = 0; !existsSync(file); i++) {
  if (i > 200) throw new Error('nobody came: ' + file); await setTimeout(50); } };\n`;

test('they go one at a time, beside the others', (t) => {
  // Each of the two holds the same file for a while, so two at once is red. It waits for the one beside them, and that
  // one for it, so one after the other is red too.
  const waits = `${HEAD}test('waits', async () => { writeFileSync('held', '', { flag: 'wx' });
    await until('beside'); await setTimeout(300); rmSync('held'); });`;
  const beside = `${HEAD}test('beside', async () => { writeFileSync('beside', ''); await until('held'); });`;
  const { status, stdout } = run(t, { [one]: waits, [two]: waits, 'a.test.mjs': beside });
  assert.equal(status, 0, stdout);
  assert.equal([...stdout.matchAll(/^# file time /gm)].length, 3);
});

test('one that is red makes the part red, and is told of; with nothing beside it, it runs too', (t) => {
  const { status, stdout } = run(t, { [one]: RED, 'a.test.mjs': PASS });
  assert.equal(status, 1);
  assert.match(stdout, /^# fail 1$/m);
  assert.equal(run(t, { [one]: PASS, 'a.test.mjs': RED }).status, 1);
  assert.equal(run(t, { [one]: PASS }).status, 0);
  assert.equal(run(t, { [one]: RED }).status, 1);
});

test('what they say comes after what the others say, so that no line is cut in two', (t) => {
  const long = `${HEAD}test('long', () => setTimeout(1500));`;
  const { stdout } = run(t, { [one]: PASS, 'a.test.mjs': long });
  const at = ['a.test.mjs', one].map((file) => stdout.search(new RegExp(`^# file time .* ${file}$`, 'm')));
  assert.ok(at[0] > 0 && at[0] < at[1], stdout);
});

test('the list names test files that are there, and a part is as long as its longest lane', () => {
  const files = new Set(testFiles());
  assert.deepEqual([...WAITS].filter((file) => !files.has(file)), []);
  assert.equal(Math.round(wall([one, two, 'a', 'b'], { [one]: 20, [two]: 15, a: 30, b: 5 })), 36);
});
