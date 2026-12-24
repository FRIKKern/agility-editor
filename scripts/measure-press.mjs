// RESULT_ID: O1-AG-APPLY-MISS-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-press.mjs 1/5     runs its share of the rounds
// The proof of the mend of dev-inspector-reach's Apply test (measure-mend.patch, the mend's own diff), in sets that are
// never added together. The pair: main with the mend, and the same with one plain `click` in the place of the press
// that waits, at 790 and 900 px. The mended test with a slowed CPU at 790 px, before and with #1101. And an author who
// scrolls by wheel and presses the label right away: what the press hit is counted, not only what went red. A round
// that never came to the label press is a setup failure: neither a miss nor a pass. A miss is a finding here and leaves
// this green: it is red only when it couldn't measure.
// The copies differ from their commits in this only: a recorder in each page, a line in panel-away.js that tells what
// it knows, the height, and that the test goes on when the link isn't under the sheet before Apply, and says so.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SHA = { before: 'e050ce68fddd9a2cff68876cbf55a112d375e42c', after: 'a38df38cbeb5a61b605db78264bac4482bd02ab7',
  main: '0ac3dd8bec2b301e9432c90dc83e0c450a5f91dd' };
const SLOW = 4;
/** Rounds of each set in one share. */
const ROUNDS = { pair: 2, slowed: 20, calm: 10, quick: 10, rushed: 5 };
const AT_ONCE = 3, STOP = 6.75 * 60000, SHOWN = 4, begun = performance.now();
const CASE = 'scripts/dev-inspector-reach.test.mjs', AUTHOR = 'scripts/press-author.test.mjs';
const HELPERS = 'test-support/chrome-env.mjs';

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
  const { before, after, main: mended } = SHA;
  for (const [name, sha] of Object.entries({ before, after, mended, clicked: mended })) {
    const tar = join(root, `${name}.tar`), dir = join(root, name);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    execFileSync('git', ['apply', resolve('scripts/measure-mend.patch')], { cwd: dir });
    // The press as it was: measured once.
    if (name === 'clicked') change(join(dir, HELPERS), [["  await pressWhenStill(tab, selector);\n  if (!await",
      "  await /** @type {any} */ (tab).click(selector);\n  if (!await"]]);
    copyFileSync('test-support/press-recorder.mjs', join(dir, 'test-support/press-recorder.mjs'));
    copyFileSync('scripts/measure-press-author.mjs', join(dir, AUTHOR));
    change(join(dir, 'src/element/chrome-harness.mjs'), [
      ['const ROOT = resolve(',
        `import { RECORD, letGo } from '../../test-support/press-recorder.mjs';\nconst ROOT = resolve(`],
      ['const close = async () => { ws.close();', 'const close = async () => { await letGo(evaluate); ws.close();'],
      [`  await send('Page.enable');\n  await ciFont(send);`, `  await send('Page.enable');\n`
        + `  if (process.env.APPLY_SLOW) await send('Emulation.setCPUThrottlingRate', { rate: ${SLOW} });\n`
        + `  await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });\n  await ciFont(send);`],
    ]);
    change(join(dir, 'src/chrome/panel-away.js'), [['  parts.set(aside, () => {\n',
      `  /** @type {any} */ (win).panelWhy = () => ({ resting: rest.resting(), byMouse: rest.byMouse(),
    covers: covers(), low, line, leaving, waits: waits(), held: held() });\n  parts.set(aside, () => {\n`]]);
    change(join(dir, CASE), [
      [name === 'after' ? '[375, 790]]' : '[375, HEIGHT]]', '[375, Number(process.env.APPLY_HEIGHT)]]'],
      [`assert.equal(await tab.evaluate(clear), false, 'the link is under the sheet before Apply');`,
        'console.log(`LINK UNDER THE SHEET ${!await tab.evaluate(clear)}`);'],
    ]);
  }
}

let runs = 0;
/** One test of one file. @param {string} root @param {string} version @param {string} file
 * @param {Record<string, string>} more @param {string} [only] */
async function run(root, version, file, more, only) {
  const log = join(root, `log-${++runs}`), start = performance.now();
  /** @type {Record<string, any>} */ const env = { ...process.env, ...more, PRESS_LOG: log };
  delete env.NODE_TEST_CONTEXT;
  const args = ['--test', '--test-reporter=tap', ...(only ? [`--test-name-pattern=${only}`] : []), file];
  const child = spawn(process.execPath, args, { cwd: join(root, version), env, timeout: 80000 });
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => { out += part; });
  await new Promise((done) => { child.once('close', done); child.once('error', done); });
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  const count = (/** @type {string} */ what) => +(out.match(new RegExp(`^# ${what} (\\d+)$`, 'm'))?.[1] ?? NaN);
  return { out, rows: lines.map((row) => JSON.parse(row)), pass: count('pass'),
    fail: count('fail') + count('cancelled'), seconds: Math.round((performance.now() - start) / 100) / 10 };
}

const say = (/** @type {string} */ what, /** @type {any} */ row) => console.log(`${what} ${JSON.stringify(row)}`);
/** The part of a report that says why. @param {string} out */
const why = (out) => out.split('\n')
  .filter((line) => !/^\s*(ok|# (Subtest|Chrome on|tests|suites|skipped|todo))/.test(line)).join('\n').slice(0, 5000);

/** What became of the presses of one round. The test presses the handle, then the label, then Apply.
 * @param {any} page @param {boolean} red */
export function verdict(page, red) {
  const downs = (page?.events ?? []).filter((/** @type {any} */ each) => each.what === 'pointerdown');
  const [handle, label, apply] = downs;
  if (handle?.is !== 'handle' || !label) return 'setup';
  if (label.is !== 'label') return 'label missed';
  if (apply?.is !== 'Apply') return red ? 'Apply missed' : 'setup';
  return red ? 'red after its presses' : 'pass';
}

/** What became of an author's press. @param {any} page @param {any} author */
function scrolled(page, author) {
  const label = page?.events.find((/** @type {any} */ each) => each.what === 'pointerdown' && each.press === 2);
  if (!author || !label || !(author.start.y > 0)) return 'setup';
  if (label.is !== 'label') return 'label missed';
  return author.field.includes('Typed') ? 'pass' : 'no words after the press';
}

/** The page's own words about the label press: as the mouse came, as it was pressed, and right after.
 * @param {any} page */
function aboutLabel(page) {
  const events = /** @type {any[]} */ (page?.events ?? []);
  const down = events.findIndex((each) => each.what === 'pointerdown' && each.press === 2);
  if (down < 0) return null;
  const short = (/** @type {any} */ each) => each && { ms: each.ms, hit: each.hit, seen: each.panel?.seen,
    text: each.panel?.text, chosen: each.panel?.chosen, why: each.panel?.why };
  const up = events.slice(0, down).findLast((each) => each.what === 'pointerup');
  return { handleLetGo: up?.ms, came: short(events.slice(0, down).findLast((each) => each.what === 'pointermove')),
    pressed: short(events[down]), after: short(events.find((each) => each.what === 'after pointerdown'
      && each.press === 2)), words: events.filter((each) => each.what === 'input').at(-1) ?? null };
}

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const [part] = (process.argv[2] ?? '1/1').split('/').map(Number);
  const root = mkdtempSync(join(tmpdir(), 'measure-press-'));
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  copies(root);
  /** @type {Record<string, Record<string, number>>} */ const sum = {};
  /** @type {Record<string, number>} */ const shown = {};
  /** @type {{ version: string, height: number, how: keyof typeof ROUNDS, round: number }[]} */ const todo = [];
  for (let round = 1; round <= Math.max(...Object.values(ROUNDS)); round++) {
    // The other commit first each time, so that none always runs beside the same others.
    const pair = ['mended', 'clicked'], both = (round + part) % 2 ? ['before', 'after'] : ['after', 'before'];
    for (const how of /** @type {(keyof typeof ROUNDS)[]} */ (Object.keys(ROUNDS))) if (round <= ROUNDS[how]) {
      for (const version of how === 'pair' ? pair : both) for (const height of how === 'pair' ? [790, 900] : [790]) {
        todo.push({ version, height, how, round });
      }
    }
  }
  const nameOf = (/** @type {typeof todo[number]} */ { version, height, how }) => `${version} ${height} px, ${how}`;
  for (const each of todo) sum[nameOf(each)] = { asked: 0, 'not run': 0 };
  const add = (/** @type {string} */ name, /** @type {string} */ what) => {
    sum[name][what] = (sum[name][what] ?? 0) + 1;
  };

  /** @param {typeof todo[number]} each */
  async function one(each) {
    const { version, height, how, round } = each, name = nameOf(each), hand = how !== 'pair' && how !== 'slowed';
    add(name, 'asked');
    if (performance.now() - begun > STOP) return add(name, 'not run');
    const env = { APPLY_HEIGHT: String(height), ...(how === 'slowed' && { APPLY_SLOW: '1' }),
      ...(hand && { AUTHOR_HAND: how }) };
    const { out, rows, pass, fail, seconds } = await run(root, version, hand ? AUTHOR : CASE, env,
      hand ? '^Scroll$' : 'at 375 px, Apply returns');
    const page = rows.findLast((row) => 'page' in row)?.page, author = rows.find((row) => row.author);
    let what = hand ? scrolled(page, author) : verdict(page, fail > 0);
    if (!(pass + fail >= 1)) what = 'setup';
    add(name, what);
    const label = aboutLabel(page);
    if (what !== 'setup') add(name, `label press hit ${label?.pressed?.hit}`);
    if (hand && author && author.start.box !== author.aimed.box) add(name, 'the scroll moved the field');
    if (hand && author && author.aimed.box !== author.pressed.box) add(name, 'the field moved between aim and press');
    if (!hand && fail > 0) add(name, 'red');
    if (label?.came?.seen === 'hidden') add(name, 'panel hidden as the mouse came to the label');
    if (label?.pressed?.seen === 'hidden') add(name, 'panel hidden as the label was pressed');
    const under = out.match(/LINK UNDER THE SHEET (\w+)/)?.[1];
    if (under === 'true') add(name, 'link under the sheet before Apply');
    say('ROUND', { set: name, share: part, round, what, seconds, under, label, ...(author && { author }) });
    if (what === 'pass' || (shown[`${name}${what}`] = (shown[`${name}${what}`] ?? 0) + 1) > SHOWN) return;
    const { calls = [], events = [], jumps: _jumps, ...state } = page ?? {};
    // In one piece: three rounds run at once.
    console.log([`NOT A PASS ${name}, share ${part}, round ${round}: ${what}`, why(out),
      `  page ${JSON.stringify(state)}`,
      ...calls.map((/** @type {any} */ row) => `  call ${JSON.stringify(row)}`),
      ...events.map((/** @type {any} */ row) => `  event ${JSON.stringify(row)}`),
      `END OF ${name}, share ${part}, round ${round}`].join('\n'));
  }
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < todo.length) await one(todo[next++]);
  }));
  console.log(`\nShare ${part}. Each line stands by itself.`);
  for (const [name, counts] of Object.entries(sum)) say(`SUM ${name}:`, counts);
  rmSync(root, { recursive: true, force: true });
  const answered = Object.values(sum).every((each) => each.asked > each['not run'] + (each.setup ?? 0));
  assert.ok(answered, 'every set has a round that came to its label press');
}

if (process.argv[1]?.endsWith('measure-press.mjs')) await main();
