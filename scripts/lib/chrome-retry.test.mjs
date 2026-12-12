// One retry when nothing answers on the port, none when another server holds it, and the no-browser guard first.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { freePort, profileDir, startChrome, stopOwnedChrome } from './chrome.mjs';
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
