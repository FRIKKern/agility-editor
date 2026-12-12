// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/lib/chrome.mjs
// Adapted: lines reflowed to 120 characters, the profile folder renamed, findChrome() added (CHROME or the usual
// install paths, null when none is there), process group cleanup added, and the oracle login note dropped.
// Start a headless Chrome on a port, or find the one already there. One profile per port, so
// checkouts run side by side. TMPDIR must be /tmp/: Chrome hangs with the default one on macOS.
// MacAppCodeSignClone off: each start otherwise leaves a full copy of Chrome in /var/folders when it is killed.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { closeOwnedChrome, ownChrome, reapStaleChrome } from './chrome-process.mjs';
import { assertBrowserAllowed } from './no-browser.mjs';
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

// Every launch passes these, and no other file builds Chrome arguments (the fence in chrome.test.mjs).
// --use-mock-keychain: with no usable login keychain (a moved HOME, a locked keychain, a session without UI)
// Chrome otherwise waits forever on a keychain prompt it cannot show.
export const CHROME_ARGS = Object.freeze(['--headless=new', '--use-mock-keychain', '--window-size=1880,1000',
  '--hide-scrollbars=false', '--force-device-scale-factor=1', '--disable-breakpad', '--disable-crash-reporter',
  '--disable-features=MacAppCodeSignClone']);
// The launch itself gets at most this long to answer on DevTools; the work after it keeps its own timeouts.
export const LAUNCH_LIMIT_MS = 15000;

const profilePrefix = '/tmp/agility-editor-chrome-owned-';
export const profileDir = (port) => `${profilePrefix}${port}`;

export function stopOwnedChrome(port, pid) {
  return closeOwnedChrome(profileDir(port), pid);
}

// Refuses on a machine marked no-browser before it reaps, borrows or spawns anything (no-browser.mjs).
// A borrowed DevTools port has no owned PID. Only the process that started a group can stop it.
export async function startChrome(port, { waitMs = LAUNCH_LIMIT_MS, stopMs = 5000, signal = undefined } = {}) {
  assertBrowserAllowed();
  const dir = profileDir(port);
  reapStaleChrome(profilePrefix);
  const up = await chromeUp(port, signal);
  signal?.throwIfAborted();
  if (up) return null;
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chrome found: set CHROME to the path of a Chrome or Chromium binary');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  closeSync(openSync(`${dir}/chrome.lock`, 'wx', 0o600));
  let child;
  try {
    child = spawn(chrome, [...CHROME_ARGS, `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'],
    { detached: true, stdio: 'ignore', env: { ...process.env, TMPDIR: '/tmp/' } });
    let gone = false;
    child.once('exit', () => { gone = true; });
    child.once('error', () => { gone = true; });
    ownChrome(dir, child);
    child.unref();
    const limit = Math.min(waitMs, LAUNCH_LIMIT_MS);
    const end = performance.now() + limit;
    while (!gone) {
      const ready = await chromeUp(port, signal);
      signal?.throwIfAborted();
      if (ready && !gone && child.pid) return child.pid;
      const remaining = end - performance.now();
      if (gone || remaining <= 0) break;
      await pause(Math.min(200, remaining), undefined, { signal });
    }
    throw new Error(gone ? `headless Chrome on ${port} exited before it came up`
      : `Chrome launch timed out after ${limit / 1000} s on ${port}: DevTools never answered /json/version`);
  } catch (error) {
    try {
      if (child) {
        // A rejected launch returns no PID to its caller, so retry while we still have the owned child.
        const close = () => closeOwnedChrome(dir, child.pid, { stopMs });
        await close().catch(close);
      } else {
        rmSync(dir, { recursive: true, force: true });
      }
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], error.message, { cause: error });
    }
    throw error;
  }
}

// Register before startup, so node:test cancellation covers connection and readiness as well as the test body.
/** @param {import('node:test').TestContext} t */
export function startTestChrome(t, port, { waitMs = LAUNCH_LIMIT_MS } = {}) {
  let startup;
  t.after(async () => {
    const pid = await startup?.catch(() => null);
    await stopOwnedChrome(port, pid);
  });
  startup = startChrome(port, { waitMs, signal: t.signal });
  return startup;
}
