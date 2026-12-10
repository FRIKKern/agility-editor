import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs, { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { chromeUp, profileDir, startChrome, stopChrome, stopOwnedChrome } from './chrome.mjs';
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

for (const failure of ['PID file write', 'DevTools readiness', 'first group stop', 'group stop']) {
  test(`Chrome launcher reports the startup error when ${failure} fails`, async (t) => {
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
