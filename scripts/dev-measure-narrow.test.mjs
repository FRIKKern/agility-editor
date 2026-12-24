// A measurement, never merged. It runs on GitHub's CI only, over whole copies of the repo that it fetches by commit.
// "The window gets narrow: the form comes into view, and Apply can be reached" (dev-edit-paragraph.test.mjs) was red once
// on train 3: 8 s after the press on Apply the form was still there, or the layout had not followed. Which of the two, and
// does main do it too? The steps are the test's own. The page writes down each press, scroll and drawing.
//   asis:    as the test does it.
//   loaded:  the same with the processor slowed four times from the resize on, as in a full run on a busy machine.
//   settled: slowed too, but Apply is pressed once it has stood still for ten frames, with nothing over it.
// Where the end doesn't come, Apply is pressed once more, standing still, to see whether the page is stuck.
//
// Decided before the run:
// - The product keeps the layout waiting if, in any run, the words are in the page and the form is gone, and the view is
//   still wide at the end.
// - The product loses a press if one both went down and came up on Apply, and the words are not in.
// - The test presses beside if every run that fails has a press that did not go down on Apply, main has such runs too or
//   has the same code there, and no settled run fails.
// - Anything else: NOT proven.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const SHA = { main: '2e0db7497fd2d6f2a6501ca77edbf30a7cf2b2a2', train: '2acc80050c53315800daa0666f25a1777d5eb284' };
const ROUNDS = 30, LANES = 4, MINUTE = 60000, begun = performance.now();
const WAYS = /** @type {const} */ (['asis', 'loaded', 'settled']);
const EDITOR = 'document.querySelector("bp-agility")', FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]';
const APPLY = `${FORM} ui-button[aria-label="Apply paragraph"] [data-slot=button]`;
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const TEXT = q(`${FORM} textarea`), BUTTON = q('ui-button[aria-label="Edit paragraph"] [data-slot=button]');

const LISTEN = `(() => {
  const start = performance.now(), log = window.pressLog = [], editor = ${EDITOR};
  const at = () => { const r = ${q(APPLY)}?.getBoundingClientRect(); return r ? [r.left, r.top].map(Math.round).join() : 'none'; };
  const note = (what, more = {}) => { if (log.length < 90) log.push({ what, ms: Math.round(performance.now() - start), apply: at(), ...more }); };
  const name = (el) => el?.localName ? el.localName + (el.dataset?.slot ? '[' + el.dataset.slot + ']' : '')
    + (el.getAttribute('aria-label') ? '(' + el.getAttribute('aria-label') + ')' : '') : 'page';
  window.pressNote = note;
  for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, (event) => {
    const path = event.composedPath(), apply = ${q(APPLY)};
    note(type, { on: name(path[0]), hit: !!apply && path.includes(apply), x: event.clientX, y: event.clientY });
  }, true);
  addEventListener('resize', () => note('resize ' + innerWidth));
  addEventListener('scroll', (event) => note('scroll', { on: name(event.target) }), true);
  const into = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...how) { note('scrollIntoView', { on: name(this) }); return into.apply(this, how); };
  editor.addEventListener('bp-agility:form-closed', () => note('form closed'));
  new MutationObserver(() => note('frame ' + editor.getAttribute('frame'))).observe(editor, { attributes: true, attributeFilter: ['frame'] });
  let was = '';
  const each = () => { const now = at(); if (now !== was) { was = now; note('Apply is drawn here'); } requestAnimationFrame(each); };
  requestAnimationFrame(each);
})()`;
const STATE = `(() => ({ form: !!${q(FORM)}, frame: ${EDITOR}.frame, asked: ${EDITOR}.getAttribute('frame'), inside: innerWidth,
  words: JSON.stringify(${EDITOR}.section).includes('Boats '), log: window.pressLog }))()`;
const STILL = `(async () => {
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  const until = performance.now() + 6000;
  let was = '', same = 0;
  while (performance.now() < until && same < 10) {
    const el = ${q(APPLY)}, r = el.getBoundingClientRect(), now = [r.left, r.top, r.width].join();
    const over = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!el.contains(over)) { el.scrollIntoView({ block: 'center', inline: 'center' }); same = 0; }
    else same = now === was ? same + 1 : 0;
    was = now;
    await frame();
  }
  return same >= 10;
})()`;

/** A folder for each version. @param {string} root */
function copies(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  for (const [name, sha] of Object.entries(SHA)) {
    const tar = join(root, `${name}.tar`), dir = join(root, name);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
  }
}

/** @param {() => Promise<unknown>} read @param {number} ms */
async function until(read, ms) {
  const end = performance.now() + ms;
  do {
    if (await read()) return true;
    await sleep(50);
  } while (performance.now() < end);
  return false;
}

/** @param {any} lib @param {number} port @param {typeof WAYS[number]} way */
async function run(lib, port, way) {
  const server = await lib.startDevServer(0);
  /** @type {any} */ let tab;
  try {
    tab = await lib.openTab(port, { timeoutMs: 15000 });
    const { evaluate, send, click } = tab;
    const size = (/** @type {number} */ width) => send('Emulation.setDeviceMetricsOverride',
      { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const must = async (/** @type {string} */ what, /** @type {string} */ read) => {
      if (!await until(() => evaluate(read).catch(() => false), 15000)) throw new Error(`never: ${what}`);
    };
    await size(1440);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.navigate', { url: server.url });
    await must('the page', `document.readyState === 'complete' && ${EDITOR}?.readOnly === false
      && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`);
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    await must('the button', `${BUTTON}?.getClientRects().length > 0`);
    await evaluate(`${BUTTON}.click()`);
    await must('the form', `document.activeElement === ${TEXT}`);
    for (const key of 'Boats ') await send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key }).then(() =>
      send('Input.dispatchKeyEvent', { type: 'keyUp', key }));
    await must('the words', `${TEXT}.value.includes('Boats ')`);
    await evaluate(LISTEN);
    if (way !== 'asis') await send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await size(700);
    await must('the words in the window', `(() => { const r = ${TEXT}.getBoundingClientRect();
      const x = Math.max(r.left, 0) + 20, y = r.top + r.height / 2;
      return x < Math.min(r.right, innerWidth) && ${TEXT}.contains(document.elementFromPoint(x, y)); })()`);
    const waits = await evaluate(`${EDITOR}.frame`) === 'wide';
    await evaluate(`window.pressNote('the test goes to Apply')`);
    if (way === 'settled') {
      if (!await evaluate(STILL)) throw new Error('never: Apply stands still');
    } else await evaluate(`${q(APPLY)}.scrollIntoView({ block: 'center', inline: 'center' })`);
    await click(APPLY);
    const ended = await until(() => evaluate(`!${q(FORM)} && ${EDITOR}.frame === 'compact'`), 8000);
    const state = await evaluate(STATE);
    const hit = (/** @type {string} */ what) => state.log.some((/** @type {any} */ each) => each.what === what && each.hit);
    const found = { ok: ended && state.words, waits, down: hit('pointerdown'), up: hit('pointerup'), clicked: hit('click'), ...state };
    if (found.ok) return { ...found, log: undefined };
    let again = null;
    if (state.form) {
      const still = await evaluate(STILL);
      await click(APPLY);
      const good = await until(() => evaluate(`!${q(FORM)} && ${EDITOR}.frame === 'compact'`), 8000);
      again = { still, good, ...await evaluate(STATE), log: undefined };
    }
    return { ...found, again };
  } finally {
    if (tab) await Promise.race([tab.close(), sleep(3000, undefined, { ref: false })]);
    await server.close();
  }
}

test('the window gets narrow, on main and on train 3', async (t) => {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const root = mkdtempSync(join(tmpdir(), 'measure-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copies(root);
  /** @type {Record<string, any>} */ const libs = {};
  for (const version of Object.keys(SHA)) {
    const load = (/** @type {string} */ file) => import(pathToFileURL(join(root, version, file)).href);
    libs[version] = { ...await load('scripts/dev.mjs'), ...await load('src/element/chrome-harness.mjs'),
      chrome: await load('scripts/lib/chrome.mjs') };
  }
  const jobs = Array.from({ length: ROUNDS }, (_, i) => WAYS.flatMap((way) =>
    Object.keys(SHA).map((version) => ({ version, way, round: i + 1 })))).flat();
  /** @type {any[]} */ const rows = [], missing = [];
  await Promise.all(Array.from({ length: LANES }, async () => {
    const { freePort, startTestChrome } = libs.main.chrome, port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (let job = jobs.shift(); job; job = performance.now() - begun < 10 * MINUTE ? jobs.shift() : undefined) {
      const found = await run(libs[job.version], port, job.way).catch((error) => ({ stopped: String(error.message).split('\n')[0] }));
      console.log(`MEASURED ${JSON.stringify({ ...job, ...found })}`);
      ('stopped' in found ? missing : rows).push({ ...job, ...found });
    }
  }));
  const bad = rows.filter((row) => !row.ok);
  for (const way of WAYS) for (const version of Object.keys(SHA)) {
    const those = rows.filter((row) => row.way === way && row.version === version), red = those.filter((row) => !row.ok);
    const count = (/** @type {(row: any) => boolean} */ is) => red.filter(is).length;
    console.log(`TABLE ${way.padEnd(8)}${version.padEnd(6)}${red.length} red of ${those.length}: `
      + `${count((row) => !row.down)} not down on Apply, ${count((row) => row.down && row.up && !row.words)} lost on Apply, `
      + `${count((row) => row.words && !row.form && row.frame === 'wide')} layout left waiting, `
      + `${count((row) => row.again?.good)} fine at the next press`);
  }
  const stuck = bad.some((row) => row.words && !row.form && row.frame === 'wide');
  const lost = bad.some((row) => row.down && row.up && !row.words);
  const beside = bad.length > 0 && bad.every((row) => !row.down) && !bad.some((row) => row.way === 'settled');
  console.log(`VERDICT ${stuck ? 'the product keeps the layout waiting' : lost ? 'the product loses a press'
    : beside ? 'the test presses beside Apply' : 'NOT proven'}`);
  assert.deepEqual(missing.map((row) => `${row.version} ${row.way} ${row.round}: ${row.stopped}`), [], 'every run got to its press');
});
