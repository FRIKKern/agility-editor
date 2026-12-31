// Every path that can put a browser on screen refuses on a machine marked no-browser, before it spawns or connects.
// The mark is faked with FLEET_NO_BROWSER_MARKER pointing at a temp file, never the real marker.
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { startChrome } from './chrome.mjs';
import { files } from './files.mjs';
import { NO_BROWSER_MARKERS, noBrowserMarkers, noBrowserMessage } from './no-browser.mjs';

const root = new URL('../../', import.meta.url).pathname;
const refused = (/** @type {any} */ e) => e.code === 'FLEET_NO_BROWSER'
  && /^Nettleseren startes ikke her/.test(e.message);

function tempDir(/** @type {import('node:test').TestContext} */ t) {
  const dir = mkdtempSync(`${tmpdir()}/no-browser-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Marks this process through a temp marker; fetch and spawn fail the test if anything reaches them. On a machine
// marked for real, the real marker is the one named, so the tests check the refusal, not which marker it names.
function marked(/** @type {import('node:test').TestContext} */ t) {
  const marker = `${tempDir(t)}/no-browser`;
  writeFileSync(marker, '');
  const before = process.env.FLEET_NO_BROWSER_MARKER;
  process.env.FLEET_NO_BROWSER_MARKER = marker;
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('fetch reached on a marked machine'); });
  const spawn = t.mock.method(childProcess, 'spawn', () => { throw new Error('spawn reached on a marked machine'); });
  syncBuiltinESMExports();
  t.after(() => {
    if (before === undefined) delete process.env.FLEET_NO_BROWSER_MARKER;
    else process.env.FLEET_NO_BROWSER_MARKER = before;
    spawn.mock.restore();
    syncBuiltinESMExports();
  });
  return { fetch, spawn };
}

test('the refusal sends browser, screenshot and window tests to the Air under the visual lock', () => {
  assert.equal(noBrowserMessage('/m'), 'Nettleseren startes ikke her: maskinen er merket med /m. '
    + 'Kjør nettleser-, skjermbilde- og vindutester på Air: '
    + "zsh /Users/frikk/pilot/pilot-kit/fleet/scripts/mac-run.sh air '<kommando>', under visual-lock.");
});

test('FLEET_NO_BROWSER_MARKER adds a marker and never drops the two real ones', () => {
  assert.deepEqual(noBrowserMarkers({}), NO_BROWSER_MARKERS);
  assert.deepEqual(noBrowserMarkers({ FLEET_NO_BROWSER_MARKER: '/x' }), [...NO_BROWSER_MARKERS, '/x']);
});

test('startChrome refuses on a marked machine without spawning or borrowing a Chrome', async (t) => {
  const { fetch, spawn } = marked(t);
  await assert.rejects(startChrome(1), refused);
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('openTab refuses on a marked machine before it opens a tab on a Chrome already there', async (t) => {
  const { fetch } = marked(t);
  await assert.rejects(openTab(1), refused);
  assert.equal(fetch.mock.callCount(), 0);
});

// A new DevTools tab is a window on a Chrome that may not be ours. judge/ fences its own openers (a separate PR).
test('every file outside judge/ that opens a DevTools tab calls the no-browser guard', () => {
  const read = (/** @type {string} */ f) => readFileSync(root + f, 'utf8');
  const openers = files(root).filter((f) => /\.m?js$/.test(f) && !/^(docs|judge)\//.test(f)
    && f !== 'scripts/lib/no-browser.test.mjs' && read(f).includes('/json/new'));
  assert.ok(openers.includes('src/element/chrome-harness.mjs'), 'the fence found no tab opener, so it fences nothing');
  assert.deepEqual(openers.filter((f) => !read(f).includes('assertBrowserAllowed(')), []);
});

// The incident: node --test on a Chrome test file on the marked machine. It must fail at once with the message, and
// the Chrome it names must never run.
test('node --test on a browser test file fails fast with the message on a marked machine', (t) => {
  const dir = tempDir(t);
  writeFileSync(`${dir}/no-browser`, '');
  writeFileSync(`${dir}/chrome`, '#!/bin/sh\ntouch "$0.ran"\nsleep 30\n', { mode: 0o755 });
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, FLEET_NO_BROWSER_MARKER: `${dir}/no-browser`, CHROME: `${dir}/chrome` };
  delete env.NODE_TEST_CONTEXT;
  const start = performance.now();
  const run = spawnSync(process.execPath, ['--test', 'src/element/bp-agility-pointer.test.mjs'],
    { cwd: root, encoding: 'utf8', timeout: 60000, env });
  const out = `${run.stdout}${run.stderr}`;
  assert.notEqual(run.status, 0, out);
  assert.match(out, /Nettleseren startes ikke her: maskinen er merket med .*no-browser\. Kjør nettleser-/);
  assert.ok(performance.now() - start < 30000, 'the refusal came at once, not after a browser wait');
  assert.equal(existsSync(`${dir}/chrome.ran`), false, 'Chrome was started');
});
