// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/lib/chrome.mjs
// Adapted: lines reflowed to 120 characters, the profile folder renamed, findChrome() added (CHROME or the usual
// install paths, null when none is there), process group cleanup added, and the oracle login note dropped.
// Start a headless Chrome on a port, or find the one already there. One profile per port, so
// checkouts run side by side. TMPDIR must be /tmp/: Chrome hangs with the default one on macOS.
// MacAppCodeSignClone off: each start otherwise leaves a full copy of Chrome in /var/folders when it is killed.
// --use-mock-keychain: with HOME moved or the keychain locked, Chrome 159 waits forever on a keychain prompt it can't
// show, and no page ever draws (barkpark-supervision #302).
// --hide-scrollbars, bare: the checks' oracles are measured without scrollbars, so bars stay hidden.
// `scrollbars` leaves that one out, for a test of what is drawn at a real bar.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { letGo, removeOurs, take, whose } from './chrome-folder.mjs';
import { closeOwnedChrome, ownChrome, reapStaleChrome, takeWhenFree } from './chrome-process.mjs';
import { assertBrowserAllowed, noBrowserMarkers } from './no-browser.mjs';
export { stopChrome } from './chrome-process.mjs';

const INSTALLED = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
];

// The Chrome binary to start: CHROME when set (and there), else the first usual install path that exists, else null.
export function findChrome(env = process.env) {
  if (env.CHROME) return existsSync(env.CHROME) ? env.CHROME : null;
  return INSTALLED.find((p) => existsSync(p)) ?? null;
}

export const chromeUp = async (port, parentSignal = undefined) => {
  try {
    const timeout = AbortSignal.timeout(1500);
    const signal = parentSignal ? AbortSignal.any([timeout, parentSignal]) : timeout;
    return (await fetch(`http://127.0.0.1:${port}/json/version`, { signal })).ok;
  } catch { return false; }
};

const MOUSE = 'primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4';
// Every Chrome start's arguments, and the only place they are written (the fence in chrome.test.mjs).
// A headless Chrome says it has no mouse, as a phone does. `mouse`: it says `hover: hover` and `pointer: fine`.
export const chromeArgs = (port, dir, mouse = false, scrollbars = false) => ['--headless=new',
  `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
  '--window-size=1880,1000', ...scrollbars ? [] : ['--hide-scrollbars'], '--force-device-scale-factor=1',
  '--disable-breakpad', '--disable-crash-reporter', '--disable-features=MacAppCodeSignClone', '--use-mock-keychain',
  ...mouse ? [`--blink-settings=${MOUSE}`] : [], 'about:blank'];

const profilePrefix = '/tmp/agility-editor-chrome-owned-';
export const profileDir = (port) => `${profilePrefix}${port}`;

export function stopOwnedChrome(port, pid) {
  return closeOwnedChrome(profileDir(port), pid);
}

// A loopback port for DevTools, below every usual ephemeral range (Linux 32768–60999, macOS 49152–65535). A port
// from bind(0) is released before Chrome binds it, and a server started on port 0 in that gap could take it: Chrome
// then waits behind it and never answers (three CI failures on 2026-12-12). No port-0 bind or outgoing socket lands
// here. It stays above 18000, which dev tests assert to keep clear of 8792 and 8793, and under the fixed ports the
// judge uses (22000–29499).
// It is taken in the same step as it is drawn, by making its profile folder: two test files that ran side by side drew
// the same number between the try and Chrome's start (EEXIST on chrome.lock, 2026-12-22). One that is taken is drawn
// again. It is let go by stopOwnedChrome, or when the process ends. A machine marked no-browser starts no Chrome, so
// there a number is drawn and no folder made.
export async function freePort(tries = 50) {
  const takes = !noBrowserMarkers().some((marker) => existsSync(marker));
  for (let i = 0; i < tries; i++) {
    const port = 18001 + Math.floor(Math.random() * 3999), dir = profileDir(port);
    if (takes && !take(dir)) continue;
    const server = createServer();
    const bound = await new Promise((done) => {
      server.once('error', () => done(false));
      server.listen(port, '127.0.0.1', () => done(true));
    });
    if (bound) return new Promise((done) => server.close(() => done(port)));
    letGo(dir);
  }
  throw new Error(`no free loopback port between 18001 and 21999 after ${tries} tries`);
}

// What answers on the port when Chrome is not up: another server (Chrome waits behind it, so a retry can't help).
async function portHolder(port) {
  try {
    const { status } = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return `another server answers HTTP ${status} there`;
  } catch { return null; }
}

// The last lines Chrome wrote to stderr (its log in the profile), for a start that failed.
function chromeLog(dir) {
  try { return readFileSync(`${dir}/chrome.log`, 'utf8').trim().split('\n').slice(-3).join(' | ').slice(0, 600); }
  catch { return ''; }
}

// Refuses on a machine marked no-browser before it reaps, borrows or spawns anything (no-browser.mjs).
// A borrowed DevTools port has no owned PID. Only the process that started a group can stop it.
// When the wait runs out with nothing on the port, the Chrome is stopped and one fresh one starts, and `log` says why.
export async function startChrome(port, { waitMs = 60000, stopMs = 5000, signal = undefined, mouse = false,
  scrollbars = false, log = (/** @type {string} */ line) => console.error(line) } = {}) {
  assertBrowserAllowed();
  reapStaleChrome(profilePrefix);
  const up = await chromeUp(port, signal);
  signal?.throwIfAborted();
  // One that another test started is not borrowed: its port is waited for.
  if (up && whose(profileDir(port)) !== 'another') {
    if (!scrollbars) return null;
    throw new Error(`a Chrome is up on ${port} already, and may hide its scrollbars: one with them needs its own port`);
  }
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chrome found: set CHROME to the path of a Chrome or Chromium binary');
  try {
    return await launch(chrome, port, { waitMs, stopMs, signal, mouse, scrollbars });
  } catch (error) {
    if (!error.retry || signal?.aborted) throw error;
    log(`${error.message}; nothing answers on ${port}, so the first Chrome is stopped and a fresh one starts`);
    return launch(chrome, port, { waitMs, stopMs, signal, mouse, scrollbars });
  }
}

async function launch(chrome, port, { waitMs, stopMs, signal, mouse, scrollbars }) {
  const dir = profileDir(port);
  // A folder with a lock in it has had its start, also when it names the process that started this one.
  if (whose(dir) !== 'ours' || existsSync(`${dir}/chrome.lock`)) await takeWhenFree(dir, { waitMs, signal });
  closeSync(openSync(`${dir}/chrome.lock`, 'wx', 0o600));
  let child, retry = false;
  try {
    const err = openSync(`${dir}/chrome.log`, 'a', 0o600);
    try {
      child = spawn(chrome, chromeArgs(port, dir, mouse, scrollbars),
        { detached: true, stdio: ['ignore', 'ignore', err], env: { ...process.env, TMPDIR: '/tmp/' } });
    } finally { closeSync(err); }
    let gone = false;
    child.once('exit', () => { gone = true; });
    child.once('error', () => { gone = true; });
    ownChrome(dir, child);
    child.unref();
    const end = performance.now() + waitMs;
    while (!gone) {
      const ready = await chromeUp(port, signal);
      signal?.throwIfAborted();
      if (ready && !gone && child.pid) return child.pid;
      const remaining = end - performance.now();
      if (gone || remaining <= 0) break;
      await pause(Math.min(200, remaining), undefined, { signal });
    }
    const holder = gone ? null : await portHolder(port);
    retry = !gone && !holder;
    const why = [holder, chromeLog(dir) && `Chrome's last words: ${chromeLog(dir)}`].filter(Boolean).join('; ');
    throw new Error((gone ? `headless Chrome on ${port} exited before it came up`
      : `headless Chrome on ${port} was not up after ${waitMs / 1000} s`) + (why ? `: ${why}` : ''));
  } catch (error) {
    try {
      if (child) {
        // A rejected launch returns no PID to its caller, so retry while we still have the owned child.
        const close = () => closeOwnedChrome(dir, child.pid, { stopMs });
        await close().catch(close);
      } else {
        removeOurs(dir);
      }
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], error.message, { cause: error });
    }
    throw Object.assign(error, { retry });
  }
}

// Register before startup, so node:test cancellation covers connection and readiness as well as the test body.
/** @param {import('node:test').TestContext} t */
export function startTestChrome(t, port, { waitMs = 60000, mouse = false, scrollbars = false } = {}) {
  let startup;
  t.after(async () => {
    const pid = await startup?.catch(() => null);
    await stopOwnedChrome(port, pid);
  });
  // Each start prints its time, so CI logs show how long starts take, not only the ones that fail.
  const begin = performance.now();
  const log = (/** @type {string} */ line) => t.diagnostic(line);
  startup = startChrome(port, { waitMs, signal: t.signal, log, mouse, scrollbars }).then((pid) => {
    if (pid) log(`Chrome on ${port} up in ${Math.round(performance.now() - begin)} ms`);
    return pid;
  });
  return startup;
}
