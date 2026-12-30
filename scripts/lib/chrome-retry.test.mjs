// One retry when nothing answers on the port, none when another server holds it, and the no-browser guard first.
// Also: who gets a Chrome with scrollbars, and two ways a group is stopped (the rest is in chrome.test.mjs).
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { chromeArgs, freePort, profileDir, startChrome, stopChrome, stopOwnedChrome } from './chrome.mjs';
import { NO_BROWSER_MARKERS } from './no-browser.mjs';
import { useChrome } from '../../test-support/chrome-env.mjs';

const gone = () => Object.assign(new Error('no such process'), { code: 'ESRCH' });

/** Fakes the no-browser markers, Chrome's spawn and the DevTools fetch; each spawned group dies on SIGTERM.
 * @param {import('node:test').TestContext} t @param {(spawned: number) => Promise<object>} answer */
function fakeChrome(t, answer, marked = false) {
  const exists = fs.existsSync;
  const marker = t.mock.method(fs, 'existsSync', (p) => (NO_BROWSER_MARKERS.includes(p) ? marked : exists(p)));
  const spawn = t.mock.method(childProcess, 'spawn',
    () => Object.assign(new EventEmitter(), { pid: 50001 + spawn.mock.callCount(), unref() {} }));
  syncBuiltinESMExports();
  t.after(() => { marker.mock.restore(); spawn.mock.restore(); syncBuiltinESMExports(); });
  useChrome(t, process.execPath);
  const fetch = t.mock.method(globalThis, 'fetch', () => answer(spawn.mock.callCount()));
  // A fake group dies on SIGTERM; any other target (the stale-Chrome reaper's) goes to the real process.kill.
  const real = process.kill.bind(process), dead = new Set();
  const ours = (/** @type {number} */ target) => target < -50000 && target >= -50000 - spawn.mock.callCount();
  const kill = t.mock.method(process, 'kill', (/** @type {number} */ target, signal) => {
    if (!ours(target)) return real(target, signal);
    if (dead.has(target)) throw gone();
    if (signal === 'SIGTERM') dead.add(target);
    return true;
  });
  const lines = /** @type {string[]} */ ([]);
  return { spawn, fetch, kill, lines, log: (/** @type {string} */ line) => { lines.push(line); } };
}

test('a Chrome whose port never opens is stopped and one fresh Chrome starts, and the log says why', async (t) => {
  const port = await freePort();
  // The first Chrome never answers; the second one does.
  const chrome = fakeChrome(t, async (spawned) => {
    if (spawned < 2) throw new TypeError('fetch failed');
    return { ok: true, status: 200 };
  });
  const pid = await startChrome(port, { waitMs: 0, stopMs: 0, log: chrome.log });
  t.after(() => stopOwnedChrome(port, pid));
  assert.equal(pid, 50002);
  assert.equal(chrome.spawn.mock.callCount(), 2);
  const stops = chrome.kill.mock.calls.map(({ arguments: [target, signal] }) => `${target} ${signal}`);
  assert.equal(stops.find((stop) => stop.startsWith('-5000')), '-50001 SIGTERM', 'the first Chrome is stopped first');
  assert.equal(chrome.lines.length, 1);
  assert.match(chrome.lines[0], new RegExp(`was not up after 0 s; nothing answers on ${port}, so the first Chrome`));
  assert.ok(fs.existsSync(profileDir(port)), 'the fresh Chrome has its own profile');
});

test('a Chrome behind another server on its port fails at once, names the server and is not retried', async (t) => {
  const port = await freePort();
  const chrome = fakeChrome(t, async () => ({ ok: false, status: 404 }));
  await assert.rejects(startChrome(port, { waitMs: 0, stopMs: 0, log: chrome.log }),
    new RegExp(`Chrome on ${port} was not up after 0 s: another server answers HTTP 404 there`));
  assert.equal(chrome.spawn.mock.callCount(), 1);
  assert.deepEqual(chrome.lines, []);
  assert.equal(fs.existsSync(profileDir(port)), false);
});

test('the no-browser guard still refuses before any fetch, spawn or retry', async (t) => {
  const chrome = fakeChrome(t, async () => assert.fail('fetched on a no-browser machine'), true);
  await assert.rejects(startChrome(await freePort(), { waitMs: 0, log: chrome.log }), { code: 'FLEET_NO_BROWSER' });
  assert.equal(chrome.fetch.mock.callCount(), 0);
  assert.equal(chrome.spawn.mock.callCount(), 0);
  assert.deepEqual(chrome.lines, []);
});

test('freePort picks a port below the ephemeral ranges and the fixed ports, and one that can be bound', async () => {
  const port = await freePort();
  assert.ok(port > 18000 && port < 22000, `${port}: above the dev tests' 18000 fence, below the fixed and OS ports`);
  const server = createServer();
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', () => done(undefined)));
  await new Promise((done) => server.close(done));
});

for (const [what, how, given] of /** @type {const} */ ([['a start that asks for nothing', {}, [false, false]],
  ['one with a mouse', { mouse: true }, [true, false]],
  ['one with scrollbars', { mouse: true, scrollbars: true }, [true, true]]])) {
  test(`${what} gets the arguments for that, also when the first Chrome never comes up`, async (t) => {
    const port = await freePort(), dir = profileDir(port);
    const { spawn, log } = fakeChrome(t, async (spawned) => {
      if (spawned < 2) throw new TypeError('fetch failed');
      return { ok: true };
    });
    const pid = await startChrome(port, { waitMs: 0, stopMs: 0, log, ...how });
    try {
      assert.deepEqual(spawn.mock.calls.map(({ arguments: args }) => args[1]),
        [chromeArgs(port, dir, ...given), chromeArgs(port, dir, ...given)]);
      assert.equal(chromeArgs(port, dir, ...given).includes('--hide-scrollbars'), !given[1]);
    } finally {
      await stopOwnedChrome(port, pid);
    }
  });
}

test('a Chrome that is up on the port already is borrowed as before, but not by a start that asks for scrollbars',
  async (t) => {
    const port = await freePort(), { spawn, log } = fakeChrome(t, async () => ({ ok: true }));
    for (const how of [{}, { mouse: true }]) assert.equal(await startChrome(port, { log, ...how }), null);
    await assert.rejects(startChrome(port, { log, scrollbars: true }),
      /up on \d+ already, and may hide its scrollbars/);
    assert.equal(spawn.mock.callCount(), 0);
  });

test('Chrome teardown propagates initial EPERM on macOS', async (t) => {
  const pid = 12345;
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  t.after(() => Object.defineProperty(process, 'platform', descriptor));
  const denied = Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
  const kill = t.mock.method(process, 'kill', () => { throw denied; });

  await assert.rejects(stopChrome(pid, { stopMs: 0 }), (error) => error === denied);
  assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), [[-pid, 'SIGTERM']]);
});

test('Chrome teardown escalates to SIGKILL when a group member survives its leader', async (t) => {
  const pid = 12345;
  let leaderAlive = true, groupAlive = true;
  const kill = t.mock.method(process, 'kill', (target, signal) => {
    if (!groupAlive || (target === pid && !leaderAlive)) throw gone();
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
