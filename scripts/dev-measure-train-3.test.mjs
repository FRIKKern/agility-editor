// A measurement, never merged. It runs on GitHub's CI only, over whole copies of the repo that it fetches by commit.
// 1. LAT-1: how many frames a carried block is late, on main, on train 3 and on train 3 with a mend. The three run side
//    by side in each round, on the same machine, as three test files do in an ordinary run.
// 2. The case "an agent changes another paragraph while the form is open", on main and on train 3. Apply is pressed as
//    the case does it, let go at once, and with 120 ms between, as a hand does it. What the press hit is written down.
// It is red when a run gives no number, or a case never got to its press. A slow drag or a lost press isn't red here:
// that is what is measured.
//
// Decided before the run:
// - LAT-1: the mend is good if its p99 is never over 1, main's is never over 1 either, and train 3 shows 2 or more in
//   more than one run. If train 3 doesn't, the cause is NOT proven, whatever the mend shows.
// - The form: the fault was there before if main loses a press: it began on Apply, no click came to Apply, and the
//   words are not in the page while the form is still open.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const SHA = { main: '2e0db7497fd2d6f2a6501ca77edbf30a7cf2b2a2', train: '9ec733302385067b545af2e6397eee184b637b3b' };
const ROUNDS = 20, LANES = 4, MINUTE = 60000, begun = performance.now();
const since = () => performance.now() - begun;

/** The mend: one file of train 3, where the block's places are read before its picture is put on the page. */
const MENDED = 'src/canvas/held-blocks.js', MENDED_BLOB = 'b5d76fbb70fc467125d3daead999867a5e8da8cb';
const READ = `  const parts = nodes.flatMap((node) => {
    const content = contentOf(node), at = boxOf(content), own = boxOf(node);
    return content && at && own ? [{ at, own, words: isWords(content) }] : [];
  });
`;
const BEFORE = '  // Drawn as the canvas is, with its type and its measures, and nothing else of it.\n';
/** @param {string} code */
function mend(code) {
  for (const part of [READ, BEFORE]) assert.equal(code.split(part).length, 2, 'the mend finds its place');
  const mended = code.replace(READ, '')
    .replace(BEFORE, () => `  // Read first: later it costs a layout of the page.\n${READ}${BEFORE}`);
  const blob = createHash('sha1').update(`blob ${Buffer.byteLength(mended)}\0${mended}`).digest('hex');
  assert.equal(blob, MENDED_BLOB, 'it is the mend that was made');
  return mended;
}

/** A folder for each version. @param {string} root */
function copies(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  for (const [name, sha] of Object.entries(SHA)) {
    const tar = join(root, `${name}.tar`), dir = join(root, name);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
  }
  cpSync(join(root, 'train'), join(root, 'mend'), { recursive: true });
  const file = join(root, 'mend', MENDED);
  writeFileSync(file, mend(readFileSync(file, 'utf8')));
  for (const name of ['main', 'train', 'mend']) symlinkSync(resolve('node_modules'), join(root, name, 'node_modules'));
}

/** One run of the feel proof in a copy. @param {string} dir @returns {Promise<any>} */
async function proof(dir) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, ['judge/browser/m1-feel.mjs'], { cwd: dir, env, timeout: MINUTE });
  const out = [], err = [];
  child.stdout.on('data', (part) => out.push(part));
  child.stderr.on('data', (part) => err.push(part));
  await new Promise((done) => { child.once('close', done); child.once('error', done); });
  try {
    const { trace, verdicts } = JSON.parse(Buffer.concat(out).toString());
    const { p95, p99 } = verdicts.find((/** @type {any} */ each) => each.id === 'LAT-1').measured;
    assert.ok(Number.isSafeInteger(p95) && Number.isSafeInteger(p99), 'LAT-1 gives two numbers');
    // Each late move: its number, and by how many frames.
    const late = trace.events.flatMap((/** @type {any} */ each, /** @type {number} */ i) =>
      each.type === 'pointer-move' && each.present_frame - each.input_frame > 1
        ? [[i, each.present_frame - each.input_frame - 1]] : []);
    return { p95, p99, late };
  } catch (error) {
    return { none: `${error.message} ${Buffer.concat(err).toString().trim().split('\n').at(-1)}`.slice(0, 300) };
  }
}

const CASE = 'an agent changes another paragraph while the form is open, page';
const APPLY = 'ui-button[aria-label="Apply paragraph"]', EDITOR = `document.querySelector('bp-agility')`;
/** In the page: writes down what comes from here on, in order, with the time. */
const LISTEN = `(() => {
  const editor = ${EDITOR}, start = performance.now(), log = window.pressLog = [];
  const p2 = () => JSON.stringify(editor.section.blocks[2]), block = () => document.querySelector('[data-block-id=p1]');
  const was = p2(), node = block();
  let stepIn = false, drawn = false;
  const note = (what, more = {}) => log.push({ what, ms: Math.round(performance.now() - start), ...more });
  const name = (el) => el?.localName ? el.localName + (el.dataset?.slot ? '[' + el.dataset.slot + ']' : '') : 'page';
  for (const type of ['pointerdown', 'pointerup', 'click', 'focusout']) addEventListener(type, (event) => {
    const path = event.composedPath();
    note(type, { on: name(path[0]), apply: path.some((el) => el.matches?.('${APPLY}') ?? false) });
  }, true);
  editor.addEventListener('bp-agility:form-closed', () => note('form closed'));
  editor.addEventListener('bp-agility:ops', () => note('ops'));
  new MutationObserver(() => {
    if (!stepIn && p2() !== was) { stepIn = true; note('the step is in'); }
    if (!drawn && block() !== node) { drawn = true; note('the block is drawn anew'); }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
})()`;
const AFTER = `({ log: window.pressLog, words: ${EDITOR}.section.blocks[1].text ?? null,
  form: !!document.querySelector('[aria-label="Edit paragraph"][role=group]') })`;

/** @param {any} lib a copy's own modules @param {number} port @param {'quick' | 'slow'} press */
async function form(lib, port, press) {
  const found = lib.cases.casesOf({}).find((/** @type {any} */ each) => lib.cases.titleOf(each) === CASE);
  assert.ok(found, 'there is such a case');
  const a = await lib.author.author(port, found.at, found.start);
  try {
    /** @type {any} */ let after;
    const applyForm = async () => {
      await a.evaluate(LISTEN);
      if (press === 'quick') await a.applyForm();
      else {
        const spot = await a.evaluate(`(async () => { const el = document.querySelector('${APPLY} [data-slot=button]');
          el.scrollIntoView({ block: 'center' });
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 14) }; })()`);
        const mouse = { ...spot, button: 'left', clickCount: 1 };
        await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
        await sleep(120);
        await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse });
        await sleep(120);
      }
      after = await a.evaluate(AFTER);
    };
    const { why } = await found.run({ ...a, applyForm });
    const has = (/** @type {string} */ what) => after?.log.some((/** @type {any} */ each) =>
      each.what === what && each.apply);
    return { why, began: !!has('pointerdown'), clicked: !!has('click'),
      applied: after?.words === 'The lamp stands here. And more', open: after?.form, log: after?.log };
  } finally { await a.close(); }
}

test('LAT-1 and the form, on each version', async (t) => {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const root = mkdtempSync(join(tmpdir(), 'measure-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copies(root);
  const say = (/** @type {string} */ what, /** @type {any} */ row) => console.log(`${what} ${JSON.stringify(row)}`);
  /** @type {string[]} */ const missing = [];

  /** @type {Record<string, any[]>} */ const lat = { main: [], train: [], mend: [] };
  for (let round = 1; round <= ROUNDS && since() < 7 * MINUTE; round++) {
    const names = Object.keys(lat), order = names.map((_, i) => names[(i + round) % names.length]);
    await Promise.all(order.map(async (name) => {
      const found = await proof(join(root, name));
      say('MEASURED LAT-1', { version: name, round, ...found });
      if ('none' in found) missing.push(`LAT-1, ${name}, round ${round}: ${found.none}`);
      else lat[name].push(found);
    }));
  }

  const jobs = Array.from({ length: ROUNDS }, (_, i) => ['main', 'train'].flatMap((version) =>
    /** @type {const} */ (['quick', 'slow']).map((press) => ({ version, press, round: i + 1 })))).flat();
  /** @type {any[]} */ const rows = [], libs = {};
  for (const version of ['main', 'train']) {
    const load = (/** @type {string} */ file) => import(pathToFileURL(join(root, version, file)).href);
    libs[version] = { author: await load('test-support/text-owner-author.mjs'),
      cases: await load('test-support/text-owner-cases.mjs'), chrome: await load('scripts/lib/chrome.mjs') };
  }
  await Promise.all(Array.from({ length: LANES }, async () => {
    const { freePort, startTestChrome } = libs.main.chrome, port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (let job = jobs.shift(); job; job = since() < 10 * MINUTE ? jobs.shift() : undefined) {
      const found = await form(libs[job.version], port, job.press)
        .catch((error) => ({ why: [`stopped: ${String(error.message).split('\n')[0]}`], began: false }));
      say('MEASURED FORM', { ...job, ...found });
      if (!found.began) missing.push(`the form, ${job.version}, ${job.press}, round ${job.round}: ${found.why}`);
      else rows.push({ ...job, ...found });
    }
  }));

  console.log('\nLAT-1, p99 of each run');
  const p99 = (/** @type {string} */ name) => lat[name].map((each) => each.p99);
  for (const name of Object.keys(lat)) console.log(`${name.padEnd(6)}${p99(name).join(' ')}`);
  const over = (/** @type {string} */ name) => p99(name).filter((each) => each >= 2).length;
  const full = Object.values(lat).every((each) => each.length === ROUNDS);
  console.log(!full ? 'LAT-1: not enough runs to say' : over('train') < 2
    ? `LAT-1: the cause is NOT proven: train 3 shows 2 or more in ${over('train')} of ${ROUNDS}`
    : over('mend') || over('main') ? `LAT-1: NOT proven: also ${over('main')} on main and ${over('mend')} mended`
      : 'LAT-1: train 3 is the cause, and the mend is good');

  console.log('\nThe form: presses lost, and cases that are red');
  const lost = (/** @type {any} */ row) => !row.clicked && !row.applied && row.open;
  for (const version of ['main', 'train']) for (const press of ['quick', 'slow']) {
    const those = rows.filter((row) => row.version === version && row.press === press);
    console.log(`${version.padEnd(6)}${press.padEnd(6)}${those.filter(lost).length} lost, `
      + `${those.filter((row) => row.why.length).length} red, of ${those.length}`);
  }
  console.log(rows.some((row) => row.version === 'main' && lost(row)) ? 'The form: main loses a press too'
    : 'The form: NOT proven that it was there before');

  for (const name of Object.keys(lat)) if (lat[name].length !== ROUNDS)
    missing.push(`LAT-1, ${name}: ${lat[name].length} numbers of ${ROUNDS}`);
  if (rows.length !== ROUNDS * 4) missing.push(`the form: ${rows.length} cases of ${ROUNDS * 4} got to their press`);
  assert.deepEqual(missing, [], 'every run gave its number');
});
