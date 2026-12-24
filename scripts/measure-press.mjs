// RESULT_ID: O1-AG-APPLY-MISS-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-press.mjs 1/5     runs its share of the rounds
// Presses on the label while the panel gives back its room, 790 and 900 px high, without and with #1101, all with a
// slowed CPU, and in sets that are never added together. In each round the panel has grown first, as it grows for an
// author (test-support/press-grow.mjs).
// `click` and `mended`: dev-inspector-reach's Apply test with the mend (measure-mend.patch, the mend's own diff), and
// the same with one plain click in the place of the press that waits. The field moves between the moment the press is
// asked for and the press: a click has aimed by then, and the mend has waited.
// `calm` and `quick`: an author who scrolls, and presses where the label was when they looked
// (measure-press-author.mjs).
// A round where the field didn't move in between is counted apart: it is no proof. A miss is a finding and leaves this
// green. It is red when, in any set, fewer than half of the planned rounds had a field that moved.
// The copies differ from their commits in this only: a recorder in each page, a line in panel-away.js that tells what
// it knows, the height, that the panel is made to grow, and that the test goes on when the link isn't under the sheet
// before Apply, and says so.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { aboutLabel, movement, scrolled, verdict } from './measure-press-read.mjs';

const SHA = { before: 'e050ce68fddd9a2cff68876cbf55a112d375e42c', after: 'a38df38cbeb5a61b605db78264bac4482bd02ab7' };
const SLOW = 4;
/** Rounds of each set in one share. */
const ROUNDS = { click: 5, mended: 5, calm: 6, quick: 6 };
/** How far the page scrolls each 16 ms under an author's hand, in px, by turns. */
const PACES = { calm: [2, 3], quick: [3, 6] };
const AT_ONCE = 3, STOP = 7 * 60000, SHOWN = 2, begun = performance.now();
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
  const { before, after } = SHA;
  for (const [name, sha] of Object.entries({ before, after, 'before-click': before, 'after-click': after })) {
    const tar = join(root, `${name}.tar`), dir = join(root, name);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    execFileSync('git', ['apply', resolve('scripts/measure-mend.patch')], { cwd: dir });
    // Where the field stands as the press is asked for. A click is the press as it was: measured once.
    change(join(dir, HELPERS), [['  await pressWhenStill(tab, selector);\n  if (!await',
      `  await tab.evaluate('window.pressAsked()');\n  await ${name.endsWith('click')
        ? '/** @type {any} */ (tab).click(selector)' : 'pressWhenStill(tab, selector)'};\n  if (!await`]]);
    for (const part of ['recorder', 'look', 'grow']) {
      copyFileSync(`test-support/press-${part}.mjs`, join(dir, `test-support/press-${part}.mjs`));
    }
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
      [`import { takeBlock } from '../test-support/grip.mjs';`,
        `import { grow } from '../test-support/press-grow.mjs';`],
      [`    await takeBlock(tab, block('a1'));`, `    await grow(tab, block('a1'));`],
      [name.startsWith('after') ? '[375, 790]]' : '[375, HEIGHT]]', '[375, Number(process.env.APPLY_HEIGHT)]]'],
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
    // The other one first each time, so that none always runs beside the same others.
    const turn = (round + part) % 2, both = turn ? ['before', 'after'] : ['after', 'before'];
    const hows = /** @type {(keyof typeof ROUNDS)[]} */ (Object.keys(ROUNDS));
    for (const how of turn ? hows : hows.toReversed()) if (round <= ROUNDS[how]) {
      for (const height of [790, 900]) for (const version of both) todo.push({ version, height, how, round });
    }
  }
  const nameOf = (/** @type {typeof todo[number]} */ { version, height, how }) => `${version} ${height} px, ${how}`;
  for (const each of todo) sum[nameOf(each)] = { asked: 0, 'not run': 0 };
  const add = (/** @type {string} */ name, /** @type {string} */ what) => {
    sum[name][what] = (sum[name][what] ?? 0) + 1;
  };

  /** @param {typeof todo[number]} each */
  async function one(each) {
    const { version, height, how, round } = each, name = nameOf(each), hand = how === 'calm' || how === 'quick';
    add(name, 'asked');
    if (performance.now() - begun > STOP) return add(name, 'not run');
    const pace = hand ? PACES[how][(round + part) % 2] : undefined;
    const env = { APPLY_HEIGHT: String(height), APPLY_SLOW: '1',
      ...(hand && { AUTHOR_HAND: how, AUTHOR_PACE: String(pace) }) };
    const { out, rows, pass, fail, seconds } = await run(root, how === 'click' ? `${version}-click` : version,
      hand ? AUTHOR : CASE, env, hand ? '^Scroll$' : 'at 375 px, Apply returns');
    const page = rows.findLast((row) => 'page' in row)?.page, author = rows.find((row) => row.author);
    let what = hand ? scrolled(page, author) : verdict(page, fail > 0);
    if (!(pass + fail >= 1)) what = 'setup';
    add(name, what);
    const label = aboutLabel(page), field = movement(page, author);
    if (what !== 'setup') {
      const missed = what === 'label missed', kind = Math.abs(field.moved) >= 1 ? 'moved' : 'did not move';
      add(name, `the panel had ${field.grown ? '' : 'not '}grown`);
      add(name, kind);
      add(name, `${kind}: ${missed ? 'missed' : 'hit'}`);
      if (field.left) add(name, 'moved away from the aim');
      if (missed) add(name, `missed, pressed ${label?.pressed?.hit}`);
      if (author) {
        const { where, letters } = author.words;
        add(name, `${kind}: words in ${where}${letters && letters < 5 ? ', not all of them' : ''}`);
        // Drawn there still, and gone by more than the edge that a scroll takes from one frame to the next.
        if (missed && field.spot?.drawnHere && Math.abs(field.spot.jump) > 18) add(name, 'FAULT 1, still drawn there');
        if (letters < 5) add(name, 'FAULT 2, letters are gone');
        if (missed && field.spot?.moving && !field.spot.scrolling) add(name, 'FAULT 3, the page stood still');
        if (field.spot?.moving) add(name, 'the field was moving as it was pressed');
      }
    }
    if (!hand && fail > 0) add(name, 'red');
    const under = out.match(/LINK UNDER THE SHEET (\w+)/)?.[1];
    if (under === 'true') add(name, 'link under the sheet before Apply');
    say('ROUND', { set: name, share: part, round, what, seconds, pace, under, field, label,
      ...(author && { author }) });
    if (what === 'pass' || (shown[`${name}${what}`] = (shown[`${name}${what}`] ?? 0) + 1) > SHOWN) return;
    const { calls = [], events = [], jumps: _jumps, drawn = [], ...state } = page ?? {};
    // In one piece: three rounds run at once.
    console.log([`NOT A PASS ${name}, share ${part}, round ${round}: ${what}`, why(out),
      `  page ${JSON.stringify(state)}`,
      ...calls.map((/** @type {any} */ row) => `  call ${JSON.stringify(row)}`),
      ...events.filter((/** @type {any} */ row) => !['wheel', 'scrolled', 'panel sized'].includes(row.what))
        .slice(-60).map((/** @type {any} */ row) => `  event ${JSON.stringify(row)}`),
      `  drawn ${JSON.stringify(drawn)}`,
      `END OF ${name}, share ${part}, round ${round}`].join('\n'));
  }
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < todo.length) await one(todo[next++]);
  }));
  console.log(`\nShare ${part}. Each line stands by itself.`);
  for (const [name, counts] of Object.entries(sum)) say(`SUM ${name}:`, counts);
  rmSync(root, { recursive: true, force: true });
  const still = Object.entries(sum).filter(([, each]) => (each.moved ?? 0) * 2 < each.asked).map(([name]) => name);
  assert.deepEqual(still, [], 'in these sets fewer than half of the planned rounds had a field that moved');
}

if (process.argv[1]?.endsWith('measure-press.mjs')) await main();
