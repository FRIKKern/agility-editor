// A measurement, never merged. It runs on GitHub's CI only, over copies of two versions, fetched by commit.
//   node scripts/measure-press.mjs 1/5     runs its share of the rounds
// Each round runs three browser tests at once, as an ordinary run does, on one version and then on the other. Then it
// makes the same three presses as an author would (measure-press-author.mjs). A red case is a finding here, and leaves
// this green: it is red only when a run gave no answer.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHA = { before: 'e050ce68fddd9a2cff68876cbf55a112d375e42c', after: 'a38df38cbeb5a61b605db78264bac4482bd02ab7' };
const ROUNDS = 20, STOP = 12 * 60000, begun = performance.now();
const CASES = [
  { name: 'p-see', file: 'scripts/dev-heading-anchor-removed-390-light.test.mjs' },
  { name: 'image names', file: 'scripts/dev-image-block-name.test.mjs' },
  { name: 'Apply', file: 'scripts/dev-inspector-reach.test.mjs', only: 'at 375 px, Apply returns' },
];
/** Only as an author: in a low window the row at the top isn't kept. */
const LOW = 'low window';
const AUTHOR = 'scripts/press-author.test.mjs';

/** @param {string} file @param {[string, string][]} changes */
function change(file, changes) {
  let code = readFileSync(file, 'utf8');
  for (const [was, now] of changes) {
    assert.equal(code.split(was).length, 2, `${file} has one place for: ${now.trim()}`);
    code = code.replace(was, () => now);
  }
  writeFileSync(file, code);
}

/** @param {string} root */
export function copies(root) {
  for (const [name, sha] of Object.entries(SHA)) {
    const tar = join(root, `${name}.tar`), dir = join(root, name);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    // Errors that say what was in the way. The version before has other helpers, and says it through the recorder.
    if (name === 'after') {
      for (const file of ['test-support/chrome-env.mjs', 'test-support/mail-frame.mjs', CASES[1].file]) {
        copyFileSync(file, join(dir, file));
      }
      const frame = '  const frame = () => new Promise((done) => requestAnimationFrame(done));\n';
      change(join(dir, 'test-support/chrome-env.mjs'), [[frame, `${frame}  if (more) window.pressNote?.('reach');\n`]]);
    }
    copyFileSync('test-support/press-recorder.mjs', join(dir, 'test-support/press-recorder.mjs'));
    copyFileSync('scripts/measure-press-author.mjs', join(dir, AUTHOR));
    change(join(dir, 'src/element/chrome-harness.mjs'), [
      ['const ROOT = resolve(',
        `import { RECORD, letGo } from '../../test-support/press-recorder.mjs';\nconst ROOT = resolve(`],
      ['const close = async () => { ws.close();', 'const close = async () => { await letGo(evaluate); ws.close();'],
      [`  await send('Page.enable');\n  await ciFont(send);`, `  await send('Page.enable');\n`
        + `  await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });\n  await ciFont(send);`],
    ]);
    const hit = '    if (hit) return attempt;\n';
    const miss = 'await evaluate(`window.pressMissed?.(${JSON.stringify(selector)}, ${attempt})`)';
    change(join(dir, 'test-support/mail-frame.mjs'), [[hit, `${hit}    if (attempt < 2) ${miss};\n`]]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
  }
}

let runs = 0;
/** One test of one file. @param {string} root @param {string} version @param {string} file @param {string} [only] */
async function run(root, version, file, only) {
  const log = join(root, `log-${++runs}`), start = performance.now();
  /** @type {Record<string, any>} */ const env = { ...process.env, PRESS_LOG: log };
  delete env.NODE_TEST_CONTEXT;
  const args = ['--test', '--test-reporter=tap', ...(only ? [`--test-name-pattern=${only}`] : []), file];
  const child = spawn(process.execPath, args, { cwd: join(root, version), env, timeout: 120000 });
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => { out += part; });
  await new Promise((done) => { child.once('close', done); child.once('error', done); });
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  const rows = lines.map((row) => JSON.parse(row));
  const count = (/** @type {string} */ what) => +(out.match(new RegExp(`^# ${what} (\\d+)$`, 'm'))?.[1] ?? NaN);
  return { out, rows, pass: count('pass'), fail: count('fail') + count('cancelled'),
    seconds: Math.round((performance.now() - start) / 1000) };
}

const say = (/** @type {string} */ what, /** @type {any} */ row) => console.log(`${what} ${JSON.stringify(row)}`);
/** The part of a report that says why. @param {string} out */
const why = (out) => out.split('\n')
  .filter((line) => !/^\s*(ok|# (Subtest|Chrome on|tests|suites|skipped|todo))/.test(line)).join('\n').slice(0, 5000);

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const [part, parts] = (process.argv[2] ?? '1/1').split('/').map(Number);
  const root = mkdtempSync(join(tmpdir(), 'measure-press-'));
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  copies(root);
  /** @type {string[]} */ const missing = [];
  /** @type {Record<string, { red: number, of: number, missed: number, authorOf: number }>} */ const sum = {};
  const versions = Object.keys(SHA);
  for (const version of versions) for (const name of [...CASES.map((each) => each.name), LOW]) {
    sum[`${version}, ${name}`] = { red: 0, of: 0, missed: 0, authorOf: 0 };
  }
  for (let round = part; round <= ROUNDS; round += parts) {
    if (performance.now() - begun > STOP) { missing.push(`round ${round}: no time left`); continue; }
    for (const version of round % 2 ? versions : [...versions].reverse()) {
      await Promise.all(CASES.map(async ({ name, file, only }) => {
        const { out, rows, pass, fail, seconds } = await run(root, version, file, only);
        const row = sum[`${version}, ${name}`];
        const page = rows.filter((each) => 'page' in each).at(-1)?.page;
        if (!(pass + fail >= 1) || !page) missing.push(`round ${round}, ${version}, ${name}: no answer\n${why(out)}`);
        else { row.of++; if (fail) row.red++; }
        // What the page's own code did to its scrolling, also where the case is green.
        say('MEASURED', { version, round, name, red: fail > 0, seconds, misses: page?.misses, jumps: page?.jumps
          .map((/** @type {any} */ each) => [each.ms, each.call, each.on, ...each.y, each.from].join(' ')) });
        if (!fail) return;
        console.log(`RED ${version}, round ${round}, ${name}\n${why(out)}`);
        const { calls = [], events = [], jumps: _jumps, ...state } = page ?? {};
        say('  page', state);
        for (const each of calls) say('  call', each);
        for (const each of events) say('  event', each);
        console.log(`END OF RED ${version}, round ${round}, ${name}`);
      }));
      await Promise.all([...CASES.map((each) => each.name), LOW].map(async (name) => {
        const { out, rows } = await run(root, version, AUTHOR, `^${name}$`), row = sum[`${version}, ${name}`];
        const found = rows.find((each) => each.author), page = rows.find((each) => 'page' in each)?.page;
        const missed = !found || found.presses.some((/** @type {any} */ each) => !each.landed)
          || (name === LOW && page?.jumps.some((/** @type {any} */ each) => Math.abs(each.y[1] - each.y[0]) > 40))
          || (name === 'image names' && !(found.first && found.again)) || (name === 'Apply' && !found.focused);
        say('AUTHOR', { version, round, name, missed, ...found, jumps: page?.jumps
          .map((/** @type {any} */ each) => [each.ms, each.call, each.on, ...each.y, each.from].join(' ')) });
        if (found) { row.authorOf++; if (missed) row.missed++; }
        else console.log(`NO ANSWER FOR AN AUTHOR: ${version}, round ${round}, ${name}\n${why(out)}`);
        if (!missed || !page) return;
        for (const each of page.calls) say('  call', each);
        for (const each of page.events) say('  event', each);
      }));
    }
  }
  console.log('\nRed cases, and presses an author loses');
  for (const [name, { red, of, missed, authorOf }] of Object.entries(sum)) {
    console.log(`SUM ${name}: ${red} red of ${of}; the author's press ${missed} missed of ${authorOf}`);
  }
  rmSync(root, { recursive: true, force: true });
  assert.deepEqual(missing, [], 'every run gave its answer');
}

if (process.argv[1]?.endsWith('measure-press.mjs')) await main();
