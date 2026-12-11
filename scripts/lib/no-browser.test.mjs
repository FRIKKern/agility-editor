import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs, { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startChrome } from './chrome.mjs';
import { files } from './files.mjs';
import { assertBrowserAllowed, NO_BROWSER_MARKER } from './no-browser.mjs';
import { useChrome } from '../../test-support/chrome-env.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const refused = (/** @type {NodeJS.ErrnoException} */ error) =>
  error.code === 'FLEET_NO_BROWSER' && /mac-run\.sh/.test(error.message);

function tempDir(/** @type {import('node:test').TestContext} */ t) {
  const dir = mkdtempSync(join(tmpdir(), 'no-browser-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// The marker is only ever tested for, never read: the real one is faked here, so the test reads the same anywhere.
function markerPresent(/** @type {import('node:test').TestContext} */ t, present) {
  const real = fs.existsSync;
  const exists = t.mock.method(fs, 'existsSync', (p) => (p === NO_BROWSER_MARKER ? present : real(p)));
  const spawn = t.mock.method(childProcess, 'spawn', () => assert.fail('spawned on a no-browser machine'));
  syncBuiltinESMExports();
  t.after(() => { exists.mock.restore(); spawn.mock.restore(); syncBuiltinESMExports(); });
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  return { spawn, fetch };
}

test('the guard refuses when the marker file exists', (t) => {
  const marker = join(tempDir(t), 'no-browser');
  writeFileSync(marker, '');
  assert.throws(() => assertBrowserAllowed(marker), refused);
});

test('the guard returns when the marker file is absent', (t) => {
  assert.equal(assertBrowserAllowed(join(tempDir(t), 'no-browser')), undefined);
});

test('startChrome refuses on a marked machine before it looks for, borrows or spawns a Chrome', async (t) => {
  const { spawn, fetch } = markerPresent(t, true);
  await assert.rejects(startChrome(1), refused);
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('startChrome goes on as before when the machine is not marked', async (t) => {
  const { spawn, fetch } = markerPresent(t, false);
  useChrome(t, join(tempDir(t), 'no-chrome-here'));
  await assert.rejects(startChrome(1), /no Chrome found/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(spawn.mock.callCount(), 0);
});

// A new harness that starts a browser, simulator or screen capture of its own must go through the guard too.
const LAUNCH = new RegExp(['--remote-debugging-port', 'chromium\\.launch', 'puppeteer\\.launch',
  'launchPersistentContext', 'simctl', 'screencapture', 'open -a'].join('|'));
test('every file that starts a browser calls the no-browser guard', () => {
  const launchers = files(ROOT).filter((f) => /\.m?js$/.test(f) && !f.startsWith('docs/')
    && !/(^|\/)no-browser(\.test)?\.mjs$/.test(f) && LAUNCH.test(readFileSync(join(ROOT, f), 'utf8')));
  assert.ok(launchers.includes('scripts/lib/chrome.mjs'), 'the fence found no launcher, so it fences nothing');
  const unguarded = launchers.filter((f) => !readFileSync(join(ROOT, f), 'utf8').includes('assertBrowserAllowed('));
  assert.deepEqual(unguarded, []);
});
