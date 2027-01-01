import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs, { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { chromeArgs, chromeUp, profileDir, startChrome, stopChrome, stopOwnedChrome } from './chrome.mjs';
import { files } from './files.mjs';
import { assertBrowserAllowed, NO_BROWSER_MARKER, NO_BROWSER_MARKERS, NO_BROWSER_MESSAGE } from './no-browser.mjs';
import { freePort, useChrome } from '../../test-support/chrome-env.mjs';

const processGone = () => Object.assign(new Error('no such process'), { code: 'ESRCH' });
const permissionDenied = () => Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
const pid = 12345;

// The no-browser markers (no-browser.mjs) are only tested for, never read. Both are faked here (the machine-wide one
// and the home one), so these pass on any machine, the marked one included.
function fakeMarker(/** @type {import('node:test').TestContext} */ t, present) {
  const real = fs.existsSync;
  const exists = t.mock.method(fs, 'existsSync', (p) => (NO_BROWSER_MARKERS.includes(p) ? present : real(p)));
  syncBuiltinESMExports();
  t.after(() => { exists.mock.restore(); syncBuiltinESMExports(); });
}

test('Chrome readiness returns false when DevTools never answers', { timeout: 5000 }, async (t) => {
  const server = createServer(() => {});
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const requested = once(server, 'request');
  const ready = chromeUp(port);
  await requested;
  assert.equal(await ready, false);
});

for (const failure of ['PID file write', 'DevTools readiness', 'first group stop', 'group stop']) {
  test(`Chrome launcher reports the startup error when ${failure} fails`, async (t) => {
    fakeMarker(t, false);
    const port = await freePort();
    const dir = profileDir(port);
    const chrome = process.env.CHROME;
    process.env.CHROME = process.execPath;
    t.after(() => {
      if (chrome === undefined) delete process.env.CHROME;
      else process.env.CHROME = chrome;
    });

    const child = Object.assign(new EventEmitter(), { pid, unref() {} });
    const spawn = t.mock.method(childProcess, 'spawn', () => child);
    const write = fs.writeFileSync;
    const writeFile = t.mock.method(fs, 'writeFileSync', (path, content) => {
      if (failure === 'PID file write' && path === `${dir}/chrome.pid`) {
        throw Object.assign(new Error('cannot write browser PID'), { code: 'EISDIR' });
      }
      return write(path, content);
    });
    syncBuiltinESMExports();
    t.after(() => { spawn.mock.restore(); writeFile.mock.restore(); syncBuiltinESMExports(); });
    t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));

    let alive = true;
    let refusals = failure === 'group stop' ? 2 : Number(failure === 'first group stop');
    const expectedRefusals = refusals;
    const kill = t.mock.method(process, 'kill', (target, signal) => {
      assert.equal(target, -pid);
      if (!alive) throw processGone();
      if (signal === 'SIGTERM') {
        if (refusals > 0) { refusals--; throw permissionDenied(); }
        alive = false;
      }
      return true;
    });

    try {
      const stopFailed = failure === 'group stop';
      await assert.rejects(startChrome(port, { waitMs: 0, stopMs: 0 }),
        (/** @type {NodeJS.ErrnoException} */ error) => {
          if (failure === 'PID file write') assert.equal(error.code, 'EISDIR');
          else assert.match(error.message, /was not up/);
          if (stopFailed) {
            assert.ok(error instanceof AggregateError);
            assert.equal(error.errors[1].code, 'EPERM');
          }
          return true;
        });
      assert.equal(spawn.mock.callCount(), 1);
      assert.ok(spawn.mock.calls[0].arguments[1].includes('--use-mock-keychain'), 'Chrome starts with a mock keychain');
      assert.ok(spawn.mock.calls[0].arguments[1].includes('--hide-scrollbars'), 'Chrome hides scrollbars');
      const signals = Array.from({ length: expectedRefusals }, () => [-pid, 'SIGTERM']);
      if (!stopFailed) signals.push([-pid, 'SIGTERM'], [-pid, 0]);
      assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), signals);
      assert.equal(existsSync(dir), stopFailed);
    } finally {
      refusals = 0;
      await stopOwnedChrome(port, pid);
    }
  });
}

test('Chrome teardown waits for macOS zombie groups to be reaped after SIGTERM', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  t.after(() => Object.defineProperty(process, 'platform', descriptor));
  const replies = [null, permissionDenied(), permissionDenied(), processGone()];
  const kill = t.mock.method(process, 'kill', () => {
    const error = replies.shift();
    assert.notEqual(error, undefined);
    if (error) throw error;
    return true;
  });

  await stopChrome(pid, { stopMs: 0 });
  assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), [
    [-pid, 'SIGTERM'], [-pid, 0], [-pid, 'SIGKILL'], [-pid, 0],
  ]);
});

test('Chrome teardown propagates initial EPERM on macOS', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  t.after(() => Object.defineProperty(process, 'platform', descriptor));
  const denied = permissionDenied();
  const kill = t.mock.method(process, 'kill', () => { throw denied; });

  await assert.rejects(stopChrome(pid, { stopMs: 0 }), (error) => error === denied);
  assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), [[-pid, 'SIGTERM']]);
});

test('Chrome teardown escalates to SIGKILL when a group member survives its leader', async (t) => {
  let leaderAlive = true, groupAlive = true;
  const kill = t.mock.method(process, 'kill', (target, signal) => {
    if (!groupAlive || (target === pid && !leaderAlive)) throw processGone();
    if (target === -pid && signal === 'SIGTERM') leaderAlive = false;
    if (target === -pid && signal === 'SIGKILL') groupAlive = false;
    return true;
  });

  await stopChrome(pid, { stopMs: 0 });
  assert.equal(leaderAlive, false);
  assert.equal(groupAlive, false);
  assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), [
    [-pid, 'SIGTERM'], [-pid, 0], [-pid, 'SIGKILL'], [-pid, 0],
  ]);
});

for (const [platform, waits] of /** @type {const} */ ([['linux', false], ['darwin', true]])) {
  test(`Chrome teardown on ${platform} ${waits ? 'waits for' : 'does not wait for'} a Chrome that was asked to go`,
    async (t) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      Object.defineProperty(process, 'platform', { value: platform });
      t.after(() => Object.defineProperty(process, 'platform', descriptor));
      let alive = true;
      const kill = t.mock.method(process, 'kill', (_, signal) => {
        if (!alive) throw processGone();
        if (signal === 'SIGKILL') alive = false;
        return true;
      });

      await stopChrome(pid, { stopMs: 120 });
      const looks = kill.mock.calls.map(({ arguments: [, signal] }) => signal).indexOf('SIGKILL') - 1;
      assert.ok(waits ? looks > 1 : looks === 1, `looked ${looks} times before it was killed`);
      assert.equal(alive, false);
    });
}

const refused = (/** @type {NodeJS.ErrnoException} */ error) =>
  error.code === 'FLEET_NO_BROWSER' && /mac-run\.sh/.test(error.message);

function tempDir(/** @type {import('node:test').TestContext} */ t) {
  const dir = mkdtempSync(`${tmpdir()}/no-browser-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function noLaunch(/** @type {import('node:test').TestContext} */ t, marked) {
  fakeMarker(t, marked);
  const spawn = t.mock.method(childProcess, 'spawn', () => assert.fail('spawned in a no-browser test'));
  syncBuiltinESMExports();
  t.after(() => { spawn.mock.restore(); syncBuiltinESMExports(); });
  return { spawn, fetch: t.mock.method(globalThis, 'fetch', async () => ({ ok: false })) };
}

test('the no-browser guard refuses when the marker file exists', (t) => {
  const marker = `${tempDir(t)}/no-browser`;
  writeFileSync(marker, '');
  assert.throws(() => assertBrowserAllowed(marker), refused);
});

test('the no-browser guard returns when the marker file is absent', (t) => {
  assert.equal(assertBrowserAllowed(`${tempDir(t)}/no-browser`), undefined);
});

test('the no-browser guard checks the machine-wide marker first and names it', (t) => {
  const dir = tempDir(t);
  const shared = `${dir}/shared-no-browser`;
  const home = `${dir}/home-no-browser`;
  writeFileSync(shared, '');
  writeFileSync(home, '');
  assert.throws(() => assertBrowserAllowed([shared, home]), (/** @type {any} */ error) =>
    refused(error) && error.marker === shared && error.message.includes(shared));
});

test('the no-browser guard refuses as before when only the home marker exists', (t) => {
  const dir = tempDir(t);
  const home = `${dir}/home-no-browser`;
  writeFileSync(home, '');
  assert.throws(() => assertBrowserAllowed([`${dir}/shared-no-browser`, home]),
    (/** @type {any} */ error) => refused(error) && error.marker === home);
  const real = fs.existsSync;
  const exists = t.mock.method(fs, 'existsSync', (p) => (NO_BROWSER_MARKERS.includes(p) ? p === NO_BROWSER_MARKER
    : real(p)));
  syncBuiltinESMExports();
  t.after(() => { exists.mock.restore(); syncBuiltinESMExports(); });
  assert.throws(() => assertBrowserAllowed(), (/** @type {any} */ error) =>
    refused(error) && error.marker === NO_BROWSER_MARKER && error.message === NO_BROWSER_MESSAGE);
});

test('the no-browser guard returns when neither marker exists', (t) => {
  const dir = tempDir(t);
  assert.equal(assertBrowserAllowed([`${dir}/shared-no-browser`, `${dir}/home-no-browser`]), undefined);
});

test('startChrome refuses on a marked machine before it looks for, borrows or spawns a Chrome', async (t) => {
  const { spawn, fetch } = noLaunch(t, true);
  await assert.rejects(startChrome(1), refused);
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('startChrome goes on as before when the machine is not marked', async (t) => {
  const { spawn, fetch } = noLaunch(t, false);
  useChrome(t, `${tempDir(t)}/no-chrome-here`);
  await assert.rejects(startChrome(1), /no Chrome found/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(spawn.mock.callCount(), 0);
});

// A new harness that starts a browser, simulator or screen capture of its own must go through the guard too.
const LAUNCH = new RegExp(['--remote-debugging-port', 'chromium\\.launch', 'puppeteer\\.launch',
  'launchPersistentContext', 'simctl', 'screencapture', 'open -a'].join('|'));
test('every file that starts a browser calls the no-browser guard', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const read = (/** @type {string} */ f) => readFileSync(root + f, 'utf8');
  const launchers = files(root).filter((f) => /\.m?js$/.test(f) && !f.startsWith('docs/')
    && !f.endsWith('/no-browser.mjs') && LAUNCH.test(read(f)));
  assert.ok(launchers.includes('scripts/lib/chrome.mjs'), 'the fence found no launcher, so it fences nothing');
  assert.deepEqual(launchers.filter((f) => !read(f).includes('assertBrowserAllowed(')), []);
});

// Chrome without a usable keychain waits forever on a prompt it cannot show, so every start takes chromeArgs.
test('the one Chrome launcher uses the mock keychain and no other file builds launch flags', () => {
  assert.ok(chromeArgs(1, '/tmp/p').includes('--use-mock-keychain'));
  const root = new URL('../../', import.meta.url).pathname;
  const own = files(root).filter((f) => /\.m?js$/.test(f) && !f.startsWith('docs/') && !f.endsWith('chrome.test.mjs')
    && /--remote-debugging|--headless/.test(readFileSync(root + f, 'utf8')));
  assert.deepEqual(own, ['scripts/lib/chrome.mjs']);
});

// A stand-in that never answers on DevTools, with a worker in its group, given a short wait of its own.
test('a Chrome that never comes up is killed with its group when its wait runs out', { timeout: 20000 }, async (t) => {
  fakeMarker(t, false);
  const bin = `${tempDir(t)}/chrome`;
  writeFileSync(bin, '#!/bin/sh\necho "$@" > "$0.args"\nsleep 60 & echo $! > "$0.worker"\nwait\n', { mode: 0o755 });
  useChrome(t, bin);
  const port = await freePort();
  await assert.rejects(startChrome(port, { waitMs: 1000 }), /was not up after 1 s/);
  assert.ok(readFileSync(`${bin}.args`, 'utf8').trim().split(' ').includes('--use-mock-keychain'));
  assert.throws(() => process.kill(Number(readFileSync(`${bin}.worker`, 'utf8')), 0), { code: 'ESRCH' });
  assert.equal(existsSync(profileDir(port)), false);
});
