// The parts of the test run: every file in exactly one, about equally long. And the tests near a draft's change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { JOBS } from '../scripts/ci-list.mjs';
import { near, nearParts } from '../scripts/ci-near.mjs';
import { deal, readTimes, testFiles, timesFrom, wall } from '../scripts/ci-tests.mjs';

/** A folder of its own with these files.
 * @param {import('node:test').TestContext} t @param {Record<string, string>} tree */
function folder(t, tree) {
  const root = mkdtempSync(join(tmpdir(), 'ci-tests-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(tree)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}
const env = { ...process.env, NODE_TEST_CONTEXT: undefined };

test('the jobs run every part of the test files, and every file is in one part', () => {
  const part = /^node scripts\/ci-tests\.mjs (\d+)\/(\d+)$/;
  const runs = JOBS.flatMap(({ run }) => run.match(part)?.slice(1).map(Number) ?? []);
  const count = runs[1];
  assert.deepEqual(runs, Array.from({ length: count }, (_, i) => [i + 1, count]).flat());
  const files = testFiles(), parts = deal(files, readTimes(), count);
  assert.ok(files.length > 1000, `${files.length} files`);
  assert.deepEqual(parts.flat().sort(), files);
  const walls = parts.map((part) => wall(part, readTimes())), longest = Math.max(...Object.values(readTimes()));
  // A single file can be longer than an even share.
  assert.ok(Math.max(...walls) < Math.max(Math.min(...walls), longest) + 30, walls.join(' '));
});

test('the files are those `node --test` finds by itself', (t) => {
  const names = ['a.test.mjs', 'b-test.js', 'c_test.cjs', 'test-d.mjs', 'test.js', 'test/e.mjs', 'x/test/y/f.js',
    'x/g.test.js', 'h.mjs', 'x/testing.js', 'atest.js', 'i.test.ts', 'test/m.mts', 'test/n.json', 'o.test.jsx',
    'node_modules/p/j.test.js', 'x/node_modules/k.test.js', '.hidden/l.test.js'];
  const root = folder(t, Object.fromEntries(names.map((name) => [name, ''])));
  const { stdout } = spawnSync(process.execPath, ['--test', '--test-reporter=tap'],
    { cwd: root, encoding: 'utf8', env });
  const found = [...stdout.matchAll(/^# Subtest: (.*)$/gm)].map(([, file]) => file.replace(/^.*ci-tests-[^/]*\//, ''));
  assert.ok(found.length >= 8, stdout);
  assert.deepEqual(testFiles(root), found.sort());
});

test('a new file is dealt without a time, and long ones are spread', () => {
  const times = { 'a.test.mjs': 100, 'b.test.mjs': 90, 'c.test.mjs': 80 };
  const parts = deal(['new.test.mjs', ...Object.keys(times)], times, 3);
  assert.deepEqual(parts.map((part) => part.filter((file) => file in times).length), [1, 1, 1]);
  assert.ok(parts.flat().includes('new.test.mjs'));
});

const PASS = "import { test } from 'node:test'; test('a', () => {});", RED = 'throw new Error("red");';
/** Runs files of a folder as a part does. @param {string} root @param {string[]} files */
const run = (root, ...files) => spawnSync(process.execPath,
  [join(process.cwd(), 'scripts/ci-tests.mjs'), 'files', ...files], { cwd: root, encoding: 'utf8', env });

test('a part fails when one of its tests does, and says how long each file took', (t) => {
  const root = folder(t, { 'good.test.mjs': PASS, 'empty.test.mjs': '', 'bad.test.mjs': RED });
  const good = run(root, 'good.test.mjs', 'empty.test.mjs');
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /^# file time \d+\.\d s good\.test\.mjs$/m);
  assert.equal(run(root, 'good.test.mjs', 'bad.test.mjs').status, 1);
});

test('a part runs its tests also when the editor\'s files can\'t be put together, and says so', (t) => {
  const own = "import { test } from 'node:test'; import assert from 'node:assert';\n"
    + "test('a', () => assert.equal(process.env.AGILITY_ONE_FILE, undefined));";
  const { status, stdout, stderr } = run(folder(t, { 'a.test.mjs': own, 'scripts/dev.mjs': '' }), 'a.test.mjs');
  assert.equal(status, 0, stdout + stderr);
  assert.match(stderr, /the editor's files could not be put together/);
});

test('a red test is run and red also in a folder whose name Node reads as a pattern', (t) => {
  for (const dir of ['[id]', '[[...path]]', '{a,b}', '{a..c}', 'x(1)', '@(a)', '+(a)', '!(a)', 'a*b', 'a?b', '!a', '#a',
    '[!a]', '[a', 'a b']) {
    const root = folder(t, { 'good.test.mjs': PASS, [`${dir}/bad.test.mjs`]: RED, [`${dir}/ok.test.mjs`]: PASS });
    assert.equal(run(root, 'good.test.mjs', `${dir}/ok.test.mjs`).status, 0, `${dir}: found`);
    const { status, stdout } = run(root, 'good.test.mjs', `${dir}/bad.test.mjs`);
    assert.equal(status, 1, dir);
    assert.match(stdout, /^# fail 1$/m, dir);
  }
});

test('a part fails when a file it was given did not run, and names it', (t) => {
  const root = folder(t, { 'good.test.mjs': PASS });
  const { status, stderr } = run(root, 'good.test.mjs', 'gone.test.mjs');
  assert.equal(status, 1);
  assert.match(stderr, /1 of 2 test files did not run: gone\.test\.mjs/);
  assert.equal(run(root).status, 1, 'and when it was given none');
});

test('the check that counts frames runs before the others and by itself, and they run when it is red', (t) => {
  const FEEL = 'judge/browser/m1-feel.test.mjs';
  const slow = "import { writeFileSync } from 'node:fs'; import { test } from 'node:test';\n"
    + "test('slow', async () => { await new Promise((go) => setTimeout(go, 400)); writeFileSync('ended', ''); });";
  const after = "import { existsSync } from 'node:fs'; import { test } from 'node:test';\n"
    + "import assert from 'node:assert'; test('after', () => assert.ok(existsSync('ended')));";
  const root = folder(t, { [FEEL]: slow, 'a.test.mjs': after, 'z.test.mjs': after });
  const { status, stdout } = run(root, 'a.test.mjs', FEEL, 'z.test.mjs');
  assert.equal(status, 0, stdout);
  assert.equal([...stdout.matchAll(/^# file time /gm)].length, 3);
  const red = run(folder(t, { [FEEL]: RED, 'a.test.mjs': PASS }), 'a.test.mjs', FEEL);
  assert.equal(red.status, 1);
  assert.match(red.stdout, /^# file time \d+\.\d s a\.test\.mjs$/m);
  assert.ok(testFiles().includes(FEEL), 'the file is still called that');
  assert.equal(Math.round(wall([FEEL, 'a', 'b'], { [FEEL]: 20, a: 10, b: 5 })), 31);
});

test('a part that is not there is refused', () => {
  for (const part of ['0/10', '11/10', 'x', '']) {
    const { status, stderr } = spawnSync(process.execPath, ['scripts/ci-tests.mjs', part], { encoding: 'utf8', env });
    assert.equal(status, 1);
    assert.match(stderr, /say which part/);
  }
});

test('the times are the middle ones of the runs, and short ones are left out', () => {
  const log = (/** @type {number} */ a) => `job\tstep\t2026-12-23T01:00:00Z # file time ${a}.0 s a.test.mjs\n`
    + 'job\tstep\t2026-12-23T01:00:00Z # file time 0.3 s b.test.mjs\n';
  assert.deepEqual(timesFrom([log(90), log(10), log(20)]), { 'a.test.mjs': 20 });
});

const TREE = {
  'scripts/own.mjs': "import './part.mjs';", 'scripts/part.mjs': '',
  'src/a.js': '', 'src/b.js': "import './a.js';", 'src/c.js': "import { b } from './b.js';",
  'src/a.test.mjs': "import './a.js';", 'src/c.test.mjs': "import './c.js';", 'src/z.test.mjs': '',
  'scripts/dev.test.mjs': "readFileSync('src/b.js')", 'page.html': '<script src="/src/b.js">',
  'docs/a.md': "'src/a.js'",
};
const jobs = [{ name: 'own job', run: 'X=1 node scripts/own.mjs --known' }];
const tree = { all: Object.keys(TREE), tests: Object.keys(TREE).filter((file) => file.endsWith('.test.mjs')),
  times: { 'scripts/dev.test.mjs': 50 }, read: (/** @type {string} */ file) => TREE[file], jobs };

test('a draft runs the nearest tests first, a changed test always, and counts what it leaves out', () => {
  // By imports, and by the paths a file names: c names b, which names a; dev reads b.
  assert.deepEqual(near(['src/a.js'], tree),
    { chosen: ['src/a.test.mjs', 'scripts/dev.test.mjs', 'src/c.test.mjs'], out: 0, own: [] });
  assert.deepEqual(near(['src/a.js'], { ...tree, budget: 10 }),
    { chosen: ['src/a.test.mjs', 'src/c.test.mjs'], out: 1, own: [] });
  assert.deepEqual(near(['scripts/dev.test.mjs', 'src/a.js'], { ...tree, budget: 50 }),
    { chosen: ['scripts/dev.test.mjs'], out: 2, own: [] });
  assert.deepEqual(near(['README.md'], tree), { chosen: [], out: 0, own: [] });
});

test('a removed file still finds the tests that name it', () => {
  const all = tree.all.filter((file) => file !== 'src/a.js'), found = near(['src/a.js'], { ...tree, all });
  assert.equal(found.chosen?.[0], 'src/a.test.mjs');
});

test('a draft that changes the file of a job of its own runs that job', () => {
  assert.deepEqual(near(['scripts/own.mjs'], tree), { chosen: [], out: 0, own: ['own job'] });
  assert.deepEqual(near(['scripts/part.mjs'], tree).own, ['own job'], 'also through a file that only the job reaches');
  for (const file of ['m2-traces', 'm2-captures', 'dev-m2-fluid', 'text-owner', 'm4-starters-build']) {
    const own = nearParts([`scripts/${file}.mjs`], JOBS)?.own;
    const names = JOBS.filter(({ run }) => run.split(' ').includes(`scripts/${file}.mjs`)).map(({ name }) => name);
    assert.ok(names.length, file);
    if (own) assert.deepEqual(own, names, file);
  }
});

const check = 'scripts/checks/example.mjs', helper = 'scripts/checks/lib/helper.mjs';
const checks = { ...tree, all: [...tree.all, check, helper], jobs: JOBS, read: file => tree.read(file) ?? '' };

test('a check that no test reaches leaves the tests near the other changes alone', () => {
  assert.deepEqual(near([check, 'src/a.js'], checks).chosen, near(['src/a.js'], checks).chosen);
});

test('a draft still runs a test that imports a check', () => {
  const read = (file) => file === 'src/z.test.mjs' ? `import '../${check}';` : checks.read(file);
  assert.deepEqual(near([check], { ...checks, read }).chosen, ['src/z.test.mjs']);
});

const checkFile = name => `scripts/checks/${name}.mjs`;

test('a draft changing pins runs the tests that start the check runner', () => {
  const chosen = nearParts([checkFile('pins')], JOBS)?.parts.flat();
  for (const name of ['check', 'check-signals', 'pr-scope']) assert.ok(chosen?.includes(`test/${name}.test.mjs`), name);
});

test('a busy draft cannot drop the tests that reach a changed check', () => {
  const chrome = checkFile('chrome-elements'), count = checkFile('renderer-count');
  const read = file => file === 'src/a.js' ? `import '../${chrome}';` : checks.read(file);
  const data = { ...checks, all: [...checks.all, chrome, count], read, budget: 3 };
  const changed = [count, chrome, 'src/z.test.mjs'];
  assert.match(String(near(changed, data).everything), /longer than a draft may/);
});

test('a helper below checks or a removed check still needs a full run when no test reaches it', () => {
  for (const file of [helper, 'scripts/checks/removed.mjs']) {
    assert.equal(near([file], checks).everything, `no test reaches ${file}`);
  }
});

test('a draft changing only an unreached check plans just the checks job', (t) => {
  const cwd = folder(t, { [check]: '', 'changed.z': check + '\0' });
  const { status, stdout, stderr } = spawnSync(process.execPath,
    [join(process.cwd(), 'scripts/ci-list.mjs'), 'plan', 'changed.z'],
    { cwd, encoding: 'utf8', env: { ...env, DRAFT: 'true', GITHUB_OUTPUT: '' } });
  assert.equal(status, 0, stderr);
  const matrix = JSON.parse(stdout.split('\n')[0].slice('matrix='.length));
  assert.deepEqual(matrix.include.map(job => job.name), ['checks']);
});

test('where the tests near a change can not be told, a draft runs everything, and says why', () => {
  /** @type {[string[], RegExp][]} */
  const cases = [
    [['src/a.js', 'src/alone.js'], /no test reaches src\/alone\.js/],
    [['src/a.js', 'data/new.yaml'], /no test reaches data\/new\.yaml/],
    [['package-lock.json'], /under every test/], [['starters/next/package.json'], /under every test/],
    [['.github/workflows/run.yml'], /under every test/],
    [['app/[id]/route.js'], /can't be looked for/], [['src/a b.test.mjs'], /can't be looked for/],
    [[], /no changed file/],
  ];
  for (const [changed, why] of cases) {
    const found = near(changed, tree);
    assert.match(String(found.everything), why);
  }
  const long = near(['scripts/dev.test.mjs'], { ...tree, budget: 49 });
  assert.match(String(long.everything), /longer than a draft may/);
  assert.equal(nearParts(['package-lock.json'], JOBS), null);
});

test('a draft that changes how the tests are dealt or run gets their own tests, and no part of a full run', () => {
  for (const file of ['ci-tests.mjs', 'ci-list.mjs', 'ci-near.mjs', 'ci-times.json', 'ci-waits.json']) {
    const { parts, own } = nearParts([`scripts/${file}`], JOBS) ?? { parts: [], own: null };
    assert.ok(parts.flat().includes('test/ci-tests.test.mjs'), file);
    assert.deepEqual(own, [], file);
  }
});

test('in this repository a change finds its own test, in at most six short jobs', () => {
  assert.ok(nearParts(['test/ci-tests.test.mjs'], JOBS)?.parts.flat().includes('test/ci-tests.test.mjs'));
  const { parts } = nearParts(['src/canvas/row-flow.js'], JOBS) ?? { parts: [] };
  assert.ok(parts.flat().includes('src/canvas/row-flow.test.mjs') && parts.length <= 6);
  // No job is much longer than its share, if it is not one long file that makes it so.
  const times = readTimes(), long = (/** @type {string[]} */ part) => Math.max(...part.map((file) => times[file] ?? 1));
  for (const part of parts) assert.ok(wall(part, times) < Math.max(200, long(part) + 5), part.join(' '));
});
