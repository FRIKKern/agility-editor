import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, rmSync, utimesSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { freePort } from '../../test-support/chrome-env.mjs';
import { findChrome, profileDir, startChrome, stopChrome, stopOwnedChrome } from './chrome.mjs';

const moduleUrl = new URL('./chrome.mjs', import.meta.url).href;
const launch = (port, mode) => spawn(process.execPath, ['--input-type=module', '-e', `
  import assert from 'node:assert/strict';
  import { once } from 'node:events';
  import { test } from 'node:test';
  import { startChrome, startTestChrome } from ${JSON.stringify(moduleUrl)};
  const port = ${port};
  const mode = ${JSON.stringify(mode)};
  if (mode === 'failure' || mode === 'timeout') {
    await test('intentional failure', { timeout: 12000 }, async (t) => {
      const pid = await startTestChrome(t, port);
      await new Promise((done) => process.send(pid, done));
      if (mode === 'failure') {
        await new Promise((done) => process.once('message', done));
        assert.fail('intentional assertion');
      }
      const keepAlive = setInterval(() => {}, 1000);
      t.after(() => clearInterval(keepAlive));
      await new Promise(() => {});
    });
    const leave = once(process, 'message');
    await new Promise((done) => process.send('hooks finished', done));
    await leave;
  } else {
    const pid = await startChrome(port);
    await new Promise((done) => process.send(pid, done));
    if (mode === 'exit') {
      await new Promise((done) => process.once('message', done));
      process.exit(0);
    }
    setInterval(() => {}, 1000);
  }
`], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, NODE_TEST_CONTEXT: '' } });

function running(dir, group) {
  const rows = execFileSync('ps', ['-ww', '-axo', 'pgid=,stat=,command='], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  }).split('\n');
  return rows.some((row) => {
    const [, pgid, status, command] = row.match(/^\s*(\d+)\s+(\S+)\s+(.*)$/) ?? [];
    if (!status || status.startsWith('Z')) return false;
    const flag = ' --user-data-dir=' + dir;
    return Number(pgid) === group || command.endsWith(flag) || command.includes(flag + ' ');
  });
}

/** @type {NodeJS.Signals[]} */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
for (const mode of ['failure', 'timeout', ...SIGNALS, 'exit', 'stale']) {
  test('Chrome group and profile are cleaned after ' + mode, { timeout: 45000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const dir = profileDir(port);
    const runner = launch(port, mode);
    const exited = once(runner, 'exit');
    let output = '';
    runner.stdout.on('data', (data) => { output += data; });
    runner.stderr.on('data', (data) => { output += data; });
    let pid;
    t.after(async () => {
      if (runner.exitCode === null && runner.signalCode === null) {
        runner.kill('SIGTERM');
        await exited;
      }
      if (pid && running(dir, pid)) await stopChrome(pid);
      rmSync(dir, { recursive: true, force: true });
    });
    [pid] = await Promise.race([
      once(runner, 'message', { signal: AbortSignal.timeout(35000) }),
      exited.then(() => assert.fail('runner exited before Chrome was ready: ' + output)),
    ]);
    assert.ok(running(dir, pid));
    if (mode === 'failure' || mode === 'timeout') {
      const finished = once(runner, 'message', { signal: AbortSignal.timeout(30000) });
      if (mode === 'failure') runner.send('continue');
      const [message] = await Promise.race([
        finished, exited.then(() => assert.fail('runner exited before its hooks finished: ' + output)),
      ]);
      assert.equal(message, 'hooks finished');
      assert.equal(running(dir, pid), false, 'a browser or helper survived the test hook');
      assert.equal(existsSync(dir), false, 'the test hook left the profile');
      runner.send('exit');
    }
    if (mode === 'exit') runner.send('continue');
    if (SIGNALS.includes(/** @type {NodeJS.Signals} */ (mode))) runner.kill(/** @type {NodeJS.Signals} */ (mode));
    if (mode === 'stale') runner.kill('SIGKILL');
    const [code, signal] = await exited;
    if (mode === 'failure') {
      assert.equal(code, 1);
      assert.match(output, /intentional assertion/);
    } else if (mode === 'timeout') {
      assert.equal(code, 1);
      assert.match(output, /test timed out/);
    } else if (mode === 'stale') {
      assert.equal(signal, 'SIGKILL');
      assert.ok(running(dir, pid), 'the orphan is still running before the next launch');
      const stale = new Date(Date.now() - 31 * 60_000);
      utimesSync(dir + '/chrome-owner.json', stale, stale);
      const nextPort = await freePort();
      const nextPid = await startChrome(nextPort);
      await stopOwnedChrome(nextPort, nextPid);
    } else if (SIGNALS.includes(/** @type {NodeJS.Signals} */ (mode))) {
      assert.equal(signal, mode);
    } else {
      assert.equal(code, 0);
    }
    const by = Date.now() + 5000;
    while (running(dir, pid) && Date.now() < by) await pause(50);
    assert.equal(running(dir, pid), false, 'a browser or helper survived teardown');
    // The runner's output carries the exit handler's own error, the first thing to read when this fails.
    assert.equal(existsSync(dir), false, 'the profile survived teardown' + (output ? ': ' + output.slice(-600) : ''));
  });
}
