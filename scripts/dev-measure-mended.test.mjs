// A measurement, never merged. It runs on GitHub's CI only, over whole copies of the repo that it fetches by commit.
// The case "the window gets narrow: the form comes into view, and Apply can be reached" was red in 3 of 185 runs: it
// pressed Apply where that was before the window got narrow. Here the mended file of this branch runs over and over, on
// main and on train 3 in turn, beside the two files that ran beside it in run 51611717733: three at once.
// First, a few runs each of:
//   late, as it was: the browser takes the new size as the mouse sets out, after Apply is measured. The old file.
//   late, mended:    the same with the mended file; the size comes half a second late there, as it presses nothing yet.
//   no wait, mended: the layout doesn't wait for the form. The mended file must say so.
//
// Decided before the run. The mend is good if "late, as it was" is red each time with a press outside the window,
// "late, mended" is green each time, "no wait" is red each time because the layout doesn't wait, and the many runs have
// no red.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SHA = { main: '2e0db7497fd2d6f2a6501ca77edbf30a7cf2b2a2', train: '2acc80050c53315800daa0666f25a1777d5eb284' };
const MINUTES = Number(process.env.MEASURE_MINUTES ?? 10), MOST = 300, FEW = 4, begun = performance.now();
const left = () => MINUTES * 60000 - (performance.now() - begun);
const FILE = 'scripts/dev-edit-paragraph.test.mjs', CASE = 'the window gets narrow';
const BESIDE = ['scripts/dev-check-says-result.test.mjs', 'scripts/dev-first-picture.test.mjs'];
const HELPER = 'test-support/dev-editor-tab.mjs', HARNESS = 'src/element/chrome-harness.mjs';
const WAITS = 'src/canvas/composing.js', OLD = 'scripts/dev-as-it-was.test.mjs';

/** In the page, from when it opens: presses, sizes and views, as they come. */
const EARS = `(() => {
  const log = window.pressLog = [], FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]';
  const APPLY = FORM + ' ui-button[aria-label="Apply paragraph"] [data-slot=button]';
  const name = (el) => el?.localName ? el.outerHTML.split('>')[0].slice(0, 60) : 'the page';
  const note = (what, more) => { log.push({ what, ms: Math.round(performance.now()), ...more }); };
  for (const type of ['pointerdown', 'click']) addEventListener(type, (event) => {
    const apply = document.querySelector(APPLY), path = event.composedPath();
    note(type, { on: name(path[0]), hit: !!apply && path.includes(apply), x: event.clientX, width: innerWidth });
  }, true);
  addEventListener('resize', () => note('resize', { width: innerWidth }));
  window.pressState = () => {
    const editor = document.querySelector('bp-agility'), form = document.querySelector(FORM);
    return { form: !!form, frame: editor.frame, width: innerWidth,
      words: JSON.stringify(editor.section).includes('Boats ') };
  };
})()`;

/** What the helper does when a wait is given up, before the case fails as it always does. */
const TOLD = `
async function told(what) {
  const { tab, draft } = heard;
  if (!tab) return;
  const row = { what };
  try {
    Object.assign(row, await tab.evaluate('({ state: pressState(), log: [...pressLog] })'));
    row.stored = JSON.stringify((await draft()).section).includes('Boats ');
  } catch (error) { row.stopped = String(error); }
  console.log('PRESSED ' + JSON.stringify(row));
}
const heard = {};
`;
/** @param {string} code */
function withEars(code) {
  const swap = (/** @type {string} */ from, /** @type {string} */ to) => {
    assert.equal(code.split(from).length, 2, `the helper has its place once: ${from}`);
    code = code.replace(from, () => to);
  };
  const gives = '  assert.fail(`Timed out waiting for ${what}`);', opened = '  const { send, evaluate } = tab;\n';
  swap(gives, `  await told(what);\n${gives}`);
  swap(opened, `${opened}  Object.assign(heard, { tab, draft });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: ${JSON.stringify(EARS)} });\n`);
  return code + TOLD;
}

const SEND = "  const send = (/** @type {string} */ method, params = {}) => new Promise((res, rej) => {\n";
/** The new size reaches the browser as the mouse sets out, or half a second late. */
const LATE = `  let held = null;
  const send = (method, params = {}) => {
    if (method === 'Emulation.setDeviceMetricsOverride' && params.width === 700) {
      held = () => { held = null; return sendNow(method, params); };
      setTimeout(() => held?.(), 500);
      return Promise.resolve({});
    }
    if (held && method === 'Input.dispatchMouseEvent') return held().then(() => sendNow(method, params));
    return sendNow(method, params);
  };
`;
const NO_WAIT = 'export function whenWritten(canvas, run) {\n';
/** @param {string} dir @param {string} file @param {string} from @param {string} to */
function change(dir, file, from, to) {
  const code = readFileSync(join(dir, file), 'utf8');
  assert.equal(code.split(from).length, 2, `${file} has its place once`);
  writeFileSync(join(dir, file), code.replace(from, () => to));
}

/** A folder for each version. @param {string} root */
function copies(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  for (const [name, sha] of Object.entries(SHA)) {
    const tar = join(root, `${name}.tar`), dir = join(root, name);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    writeFileSync(join(dir, HELPER), withEars(readFileSync(join(dir, HELPER), 'utf8')));
    cpSync(join(dir, FILE), join(dir, OLD));
    cpSync(resolve(FILE), join(dir, FILE));
  }
  for (const name of ['late', 'nowait']) cpSync(join(root, 'main'), join(root, name), { recursive: true });
  change(join(root, 'late'), HARNESS, SEND, `${LATE}${SEND.replace('const send =', 'const sendNow =')}`);
  change(join(root, 'nowait'), WAITS, NO_WAIT, `${NO_WAIT}  return false;\n`);
}

/** Runs a test file as a process of its own. @param {string} dir @param {string[]} args
 * @returns {{ out: Promise<string>, stop: () => void }} */
function start(dir, args) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, ['--test', '--test-reporter=tap', ...args],
    { cwd: dir, env, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', (part) => { out += part; });
  // All that it said, or what there is two seconds after it ended.
  const done = new Promise((end) => {
    for (const type of ['close', 'error']) child.once(type, () => end(out));
    child.once('exit', () => { setTimeout(() => end(out), 2000); });
  });
  return { out: /** @type {Promise<string>} */ (done), stop: () => { child.kill('SIGTERM'); } };
}

test('the narrow window, mended, over and over, beside the same two files', async () => {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const root = mkdtempSync(join(tmpdir(), 'measure-')); // goes with the machine
  copies(root);
  const names = Object.keys(SHA), beside = { runs: 0, red: 0 };
  let over = false;
  /** @type {Set<() => void>} */ const stops = new Set();
  const others = BESIDE.map(async (file) => {
    for (let i = 0; !over; i++) {
      const one = start(join(root, names[i % 2]), [file]);
      stops.add(one.stop);
      const out = await one.out;
      stops.delete(one.stop);
      if (over) break;
      beside.runs++;
      if (!/^# fail 0$/m.test(out)) beside.red++;
    }
  });
  /** @type {{ version: string, ok: boolean, ms: number }[]} */ const rows = [];
  /** @type {string[]} */ const missing = [];
  /** @param {string} version @param {string} dir @param {string} file */
  async function once(version, dir, file) {
    const out = await start(join(root, dir), [`--test-name-pattern=${CASE}`, file]).out;
    const said = out.match(new RegExp(`^(not )?ok \\d+ - ${CASE}[^\\n]*\\n  ---\\n  duration_ms: ([\\d.]+)`, 'm'));
    if (!said) return void missing.push(`${version}: ${out.slice(-300)}`);
    rows.push({ version, ok: !said[1], ms: Math.round(Number(said[2])) });
    const why = said[1] && [/^  error: .*$/m, /^# PRESSED .*$/m].map((line) => out.match(line)?.[0]).join(' ');
    if (why) console.log(`RED ${version}: ${why}`);
  }
  for (let i = 0; i < FEW; i++) {
    await once('late, as it was', 'late', OLD);
    await once('late, mended', 'late', FILE);
    await once('no wait, mended', 'nowait', FILE);
  }
  for (let i = 0; i < MOST && left() > 35000; i++) await once(names[i % 2], names[i % 2], FILE);
  over = true;
  for (const stop of stops) stop();
  await Promise.all(others);
  for (const version of ['late, as it was', 'late, mended', 'no wait, mended', ...names]) {
    const those = rows.filter((row) => row.version === version), ms = those.map((row) => row.ms).sort((a, b) => a - b);
    console.log(`TABLE ${version.padEnd(17)}${those.filter((row) => !row.ok).length} red of ${those.length}, `
      + `${ms[ms.length >> 1]} ms in the middle, ${ms.at(-1)} at most`);
  }
  console.log(`BESIDE ${beside.runs} files ran to their end beside it, ${beside.red} of them red`);
  assert.deepEqual(missing, [], 'every run gave an answer');
  assert.ok(rows.length > 20, `only ${rows.length} runs`);
});
