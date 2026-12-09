import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { chromeUp, profileDir, startChrome, stopChrome } from './chrome.mjs';
import { freePort } from '../../test-support/chrome-env.mjs';

const processGone = () => Object.assign(new Error('no such process'), { code: 'ESRCH' });
const permissionDenied = () => Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
const pid = 12345;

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

for (const failure of ['PID file write', 'DevTools readiness', 'group stop', 'PID file removal']) {
  test(`Chrome launcher reports the startup error when ${failure} fails`, async (t) => {
    const pidFileFailure = failure === 'PID file write';
    const port = await freePort();
    const dir = profileDir(port), pidFile = `${dir}/chrome.pid`;
    mkdirSync(dir);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    if (pidFileFailure) mkdirSync(pidFile);

    const chrome = process.env.CHROME;
    process.env.CHROME = process.execPath;
    t.after(() => {
      if (chrome === undefined) delete process.env.CHROME;
      else process.env.CHROME = chrome;
    });

    const child = Object.assign(new EventEmitter(), { pid, unref() {} });
    const spawn = t.mock.method(childProcess, 'spawn', () => child);
    syncBuiltinESMExports();
    t.after(() => { spawn.mock.restore(); syncBuiltinESMExports(); });
    t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));

    let alive = true;
    const kill = t.mock.method(process, 'kill', (target, signal) => {
      assert.equal(target, -pid);
      if (!alive) throw processGone();
      if (signal === 'SIGTERM') {
        if (failure === 'group stop') throw permissionDenied();
        if (failure === 'PID file removal') { rmSync(pidFile); mkdirSync(pidFile); }
        alive = false;
      }
      return true;
    });

    const expected = pidFileFailure ? { code: 'EISDIR' } : /was not up/;
    await assert.rejects(startChrome(port, { waitMs: 0, stopMs: 0 }), expected);
    assert.equal(spawn.mock.callCount(), 1);
    const signals = failure === 'group stop' ? [[-pid, 'SIGTERM']] : [[-pid, 'SIGTERM'], [-pid, 0]];
    assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), signals);
    assert.equal(existsSync(pidFile), pidFileFailure || failure === 'PID file removal');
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
