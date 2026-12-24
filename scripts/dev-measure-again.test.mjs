// A measurement, never merged. It runs on GitHub's CI only, over whole copies of the repo that it fetches by commit.
// The case "the window gets narrow: the form comes into view, and Apply can be reached" was red once on train 3 (run
// 51611717733). Here it runs over and over from its own unchanged file, on main and on train 3 in turn, beside the two
// files that ran beside it then: three at once, as in an ordinary run. The helper that opens the page is given ears:
// when the case gives up waiting, what happened to the press is written down, and Apply is pressed once more.
//
// Decided before the run:
// - A product fault: the press came down and up on Apply and the words are not in, or the words are in and the form is
//   gone and the view stays wide.
// - An old fault: red on both versions.
// - Red on none: unexplained.
// A red case doesn't make this red: that is what is measured. A run that gives no answer does.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SHA = { main: '2e0db7497fd2d6f2a6501ca77edbf30a7cf2b2a2', train: '2acc80050c53315800daa0666f25a1777d5eb284' };
const MINUTES = Number(process.env.MEASURE_MINUTES ?? 10), MOST = 120, begun = performance.now();
const left = () => MINUTES * 60000 - (performance.now() - begun);
const FILE = 'scripts/dev-edit-paragraph.test.mjs', CASE = 'the window gets narrow';
const BESIDE = ['scripts/dev-check-says-result.test.mjs', 'scripts/dev-first-picture.test.mjs'];
const HELPER = 'test-support/dev-editor-tab.mjs';

/** In the page, from when it opens: presses, scrolls and views, as they come. It draws and measures nothing else. */
function ears() {
  /** @type {any[]} */ const log = [];
  const page = /** @type {any} */ (window), at = () => Math.round(performance.now());
  const FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]';
  const APPLY = `${FORM} ui-button[aria-label="Apply paragraph"] [data-slot=button]`;
  const name = (/** @type {any} */ el) => el?.localName ? el.outerHTML.split('>')[0].slice(0, 110) : 'the page';
  const note = (/** @type {string} */ what, more = {}) => {
    log.push({ what, ms: at(), ...more });
    if (log.length > 60) log.shift();
  };
  page.pressLog = log;
  for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, (/** @type {any} */ event) => {
    const apply = document.querySelector(APPLY), r = apply?.getBoundingClientRect(), path = event.composedPath();
    note(type, { on: name(path[0]), under: name(document.elementFromPoint(event.clientX, event.clientY)),
      hit: !!apply && path.includes(apply), x: event.clientX, y: event.clientY,
      apply: r ? [r.left, r.top, r.width, r.height].map(Math.round) : null });
  }, true);
  addEventListener('resize', () => note('resize', { width: innerWidth }));
  addEventListener('scroll', (event) => note('scroll', { on: name(event.target), y: Math.round(scrollY) }), true);
  addEventListener('bp-agility:form-closed', () => note('the form is closed'), true);
  const into = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function scrolled(/** @type {any[]} */ ...how) {
    note('scrollIntoView', { on: name(this) });
    return into.apply(this, /** @type {any} */ (how));
  };
  page.pressState = () => {
    const editor = /** @type {any} */ (document.querySelector('bp-agility')), form = document.querySelector(FORM);
    const r = document.querySelector(APPLY)?.getBoundingClientRect();
    return { form: !!form, frame: editor.frame, width: innerWidth, readOnly: editor.readOnly,
      note: form?.lastElementChild?.textContent, box: form?.querySelector('textarea')?.value,
      words: JSON.stringify(editor.section).includes('Boats '), focus: name(document.activeElement),
      apply: r ? [r.left, r.top, r.width, r.height].map(Math.round) : null,
      over: r ? name(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) : null };
  };
}

/** What the helper does when a wait is given up, before the case fails as it always does. */
const TOLD = `
async function told(what) {
  const { tab, draft } = heard;
  if (!tab) return;
  const row = { what };
  try {
    Object.assign(row, await tab.evaluate('({ state: pressState(), log: [...pressLog] })'));
    row.stored = JSON.stringify((await draft()).section).includes('Boats ');
    const apply = 'bp-agility [role=group][aria-label="Edit paragraph"] ui-button[aria-label="Apply paragraph"]'
      + ' [data-slot=button]';
    if (row.state.form) {
      await tab.evaluate("document.querySelector(" + JSON.stringify(apply) + ").scrollIntoView({ block: 'center' })");
      await setTimeout(1000);
      await tab.click(apply);
      await setTimeout(2000);
      row.again = await tab.evaluate('pressState()');
      row.storedAgain = JSON.stringify((await draft()).section).includes('Boats ');
    }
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
  await send('Page.addScriptToEvaluateOnNewDocument', { source: ${JSON.stringify(`(${ears})()`)} });\n`);
  return code + TOLD;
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
  }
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

test('the window gets narrow, over and over, beside the same two files', async () => {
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
  for (let i = 0; i < MOST && left() > 35000; i++) {
    const version = names[i % 2], out = await start(join(root, version), [`--test-name-pattern=${CASE}`, FILE]).out;
    const said = out.match(new RegExp(`^(not )?ok \\d+ - ${CASE}[^\\n]*\\n  ---\\n  duration_ms: ([\\d.]+)`, 'm'));
    if (!said) { missing.push(`${version}, ${i}: ${out.slice(-300)}`); continue; }
    rows.push({ version, ok: !said[1], ms: Math.round(Number(said[2])) });
    if (said[1]) console.log(`RED ${version} ${i} ${out.match(/^# PRESSED .*$/m)?.[0] ?? out.slice(0, 3000)}`);
  }
  over = true;
  for (const stop of stops) stop();
  await Promise.all(others);
  for (const version of names) {
    const those = rows.filter((row) => row.version === version), ms = those.map((row) => row.ms).sort((a, b) => a - b);
    console.log(`TABLE ${version.padEnd(6)}${those.filter((row) => !row.ok).length} red of ${those.length}, `
      + `${ms[ms.length >> 1]} ms in the middle, ${ms.at(-1)} at most`);
  }
  console.log(`BESIDE ${beside.runs} files ran to their end beside it, ${beside.red} of them red`);
  assert.deepEqual(missing, [], 'every run gave an answer');
  assert.ok(rows.length > 20, `only ${rows.length} runs`);
});
