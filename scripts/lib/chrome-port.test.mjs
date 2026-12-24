// Two processes never start their browser on the same port. No browser here: only ports and their folders.
import { deepEqual, equal, match, ok, rejects } from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs, { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { freePort, profileDir, startChrome, stopOwnedChrome } from './chrome.mjs';
import { NO_BROWSER_MARKERS } from './no-browser.mjs';
import { useChrome } from '../../test-support/chrome-env.mjs';

const moduleUrl = new URL('./chrome.mjs', import.meta.url).href;

/** A process that draws its numbers from the same row as every other, and takes a port when it is told to.
 * @param {import('node:test').TestContext} t @param {number} [from] where in the row it begins */
async function drawer(t, from = Math.random()) {
  const child = childProcess.spawn(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    // As on a machine that may start a browser: a marked one makes no folders.
    const exists = fs.existsSync;
    fs.existsSync = (p) => !${JSON.stringify(NO_BROWSER_MARKERS)}.includes(p) && exists(p);
    syncBuiltinESMExports();
    const { freePort } = await import(${JSON.stringify(moduleUrl)});
    let n = 0;
    Math.random = () => (${from} + n++ * 0.0137) % 1;
    process.on('message', async (what) => {
      if (what === 'draw') process.send(await freePort());
      else process.exit(0);
    });
    process.send('ready');
  `], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, NODE_TEST_CONTEXT: '' } });
  const gone = once(child, 'exit');
  // It ends as a process does, and lets go of its port.
  t.after(async () => {
    // It may have ended with the news still on its way: nobody is there to read this (EPIPE), and `gone` comes.
    if (child.connected) await new Promise((sent, fail) => {
      child.send('exit', (/** @type {NodeJS.ErrnoException | null} */ error) =>
        error && error.code !== 'EPIPE' ? fail(error) : sent(null));
    });
    await gone;
  });
  await once(child, 'message');
  return { child, gone, async draw() {
    const answer = once(child, 'message');
    child.send('draw');
    return /** @type {number} */ ((await answer)[0]);
  } };
}

/** A Chrome that is up at once, on a machine that may start one. @param {import('node:test').TestContext} t */
function fakeChrome(t, up = () => true) {
  const exists = fs.existsSync, PID = 60001;
  const marker = t.mock.method(fs, 'existsSync', (p) => !NO_BROWSER_MARKERS.includes(p) && exists(p));
  const spawn = t.mock.method(childProcess, 'spawn', () => Object.assign(new EventEmitter(), { pid: PID, unref() {} }));
  syncBuiltinESMExports();
  t.after(() => { marker.mock.restore(); spawn.mock.restore(); syncBuiltinESMExports(); });
  useChrome(t, process.execPath);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: up(), status: 200 }));
  const real = process.kill.bind(process);
  let alive = true;
  t.mock.method(process, 'kill', (/** @type {number} */ target, signal) => {
    if (target !== -PID) return real(target, signal);
    if (!alive) throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
    if (signal === 'SIGTERM') alive = false;
    return true;
  });
  return { spawn, started: () => spawn.mock.callCount() > 0 };
}

test('two processes that draw the same number, one after the other, get two ports', { timeout: 20000 }, async (t) => {
  const from = Math.random(), [a, b] = [await drawer(t, from), await drawer(t, from)];
  const first = await a.draw(), second = await b.draw();
  ok(first !== second, `both got ${first}`);
  deepEqual([first, second].map((port) => JSON.parse(readFileSync(`${profileDir(port)}/chrome-owner.json`, 'utf8'))),
    [{ owner: a.child.pid }, { owner: b.child.pid }]);
});

test('eight processes that draw the same numbers at once get eight ports, and leave none taken behind them', {
  timeout: 30000,
}, async (t) => {
  const from = Math.random(), all = await Promise.all(Array.from({ length: 8 }, () => drawer(t, from)));
  const ports = await Promise.all(all.map(({ draw }) => draw()));
  equal(new Set(ports).size, 8, ports.join(' '));
  for (const { child, gone } of all) { child.send('exit'); await gone; }
  deepEqual(ports.filter((port) => existsSync(profileDir(port))), []);
});

test('a port drawn here is started on here, and is free again once its Chrome is stopped', async (t) => {
  const { started } = fakeChrome(t, () => started()), port = await freePort();
  const pid = await startChrome(port, { waitMs: 0 });
  equal(JSON.parse(readFileSync(`${profileDir(port)}/chrome-owner.json`, 'utf8')).pid, pid);
  await stopOwnedChrome(port, pid);
  equal(existsSync(profileDir(port)), false);
  const unused = await freePort();
  await stopOwnedChrome(unused, undefined);
  equal(existsSync(profileDir(unused)), false, 'also one that no Chrome was started on');
});

test('a port that was not drawn, and that a living process has: its Chrome is not borrowed, and it is said', {
  timeout: 20000,
}, async (t) => {
  const other = await drawer(t), port = await other.draw();
  let held = true;
  const { spawn, started } = fakeChrome(t, () => held || started());
  await rejects(startChrome(port, { waitMs: 200 }), (/** @type {Error} */ error) => {
    match(error.message, new RegExp(`${port} is taken by process ${other.child.pid}, and was not free after 0.2 s`));
    return true;
  });
  equal(spawn.mock.callCount(), 0);
  // Once that process is done, the port is taken. Its Chrome answers no more: it may be gone before the port is asked.
  held = false;
  const starts = startChrome(port, { waitMs: 10000 });
  other.child.send('exit');
  const pid = await starts;
  equal(spawn.mock.callCount(), 1);
  await stopOwnedChrome(port, pid);
});

test('what a dead run left on a port is not in the way', { timeout: 20000 }, async (t) => {
  const dead = await drawer(t), port = await dead.draw();
  dead.child.kill('SIGKILL');
  await dead.gone;
  ok(existsSync(profileDir(port)), 'it had no time to let go');
  const { started } = fakeChrome(t, () => started());
  await stopOwnedChrome(port, await startChrome(port, { waitMs: 0 }));
  equal(existsSync(profileDir(port)), false);
});

test('no Chrome starts in a folder of the process that started this one, when one has started there', async (t) => {
  const { started } = fakeChrome(t, () => started()), port = await freePort(), dir = profileDir(port);
  await stopOwnedChrome(port, undefined);
  mkdirSync(dir);
  writeFileSync(`${dir}/chrome-owner.json`, JSON.stringify({ owner: process.ppid }));
  writeFileSync(`${dir}/chrome.lock`, '');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await rejects(startChrome(port, { waitMs: 0 }), /is taken by process \d+, .* the folder is left over/);
});

test('a machine marked for no browsers draws a port and makes no folder', async (t) => {
  const before = process.env.FLEET_NO_BROWSER_MARKER;
  fakeChrome(t);
  t.after(() => {
    if (before === undefined) delete process.env.FLEET_NO_BROWSER_MARKER;
    else process.env.FLEET_NO_BROWSER_MARKER = before;
  });
  process.env.FLEET_NO_BROWSER_MARKER = process.execPath;
  const port = await freePort();
  ok(port > 18000);
  await rejects(startChrome(port), { code: 'FLEET_NO_BROWSER' });
  equal(existsSync(profileDir(port)), false);
});

test('a port drawn here can be started on by a process this one starts, and that one alone', async (t) => {
  const theirs = await (await drawer(t)).draw();
  fakeChrome(t);
  const port = await freePort();
  t.after(() => stopOwnedChrome(port, undefined));
  const asked = childProcess.execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { whose } from ${JSON.stringify(new URL('./chrome-folder.mjs', import.meta.url).href)};
    console.log(${JSON.stringify([port, theirs].map(profileDir))}.map(whose).join());
  `], { encoding: 'utf8' });
  equal(asked.trim(), 'ours,another');
});
