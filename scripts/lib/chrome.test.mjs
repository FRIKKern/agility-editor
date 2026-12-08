import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { profileDir, startChrome, stopChrome } from './chrome.mjs';

const processGone = () => Object.assign(new Error('no such process'), { code: 'ESRCH' });
const pid = 12345;

for (const pidFileFailure of [true, false]) {
  const failure = pidFileFailure ? 'PID file write' : 'DevTools readiness';
  test(`Chrome launcher stops its process group when ${failure} fails after spawn`, async (t) => {
    const port = 31500 + (process.pid % 500);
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
      if (signal === 'SIGTERM') alive = false;
      return true;
    });

    const expected = pidFileFailure ? { code: 'EISDIR' } : /was not up/;
    await assert.rejects(startChrome(port, { waitMs: 0, stopMs: 0 }), expected);
    assert.equal(spawn.mock.callCount(), 1);
    assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), [[-pid, 'SIGTERM'], [-pid, 0]]);
    assert.equal(existsSync(pidFile), pidFileFailure);
  });
}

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
