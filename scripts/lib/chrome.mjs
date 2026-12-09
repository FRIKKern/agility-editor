// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/lib/chrome.mjs
// Adapted: lines reflowed to 120 characters, the profile folder renamed, findChrome() added (CHROME or the usual
// install paths, null when none is there), process group cleanup added, and the oracle login note dropped.
// Start a headless Chrome on a port, or find the one already there. One profile per port, so
// checkouts run side by side. TMPDIR must be /tmp/: Chrome hangs with the default one on macOS.
// MacAppCodeSignClone off: each start otherwise leaves a full copy of Chrome in /var/folders when it is killed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';

const INSTALLED = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
];

// The Chrome binary to start: CHROME when set (and there), else the first usual install path that exists, else null.
export function findChrome(env = process.env) {
  if (env.CHROME) return existsSync(env.CHROME) ? env.CHROME : null;
  return INSTALLED.find((p) => existsSync(p)) ?? null;
}

export const chromeUp = async (port) => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch { return false; }
};

// The profile folder for a port. Every pid file for that Chrome (chrome.pid) lives in it.
export const profileDir = (port) => `/tmp/agility-editor-chrome-${port}`;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Returns whether the group may still exist. @param {number} group @param {NodeJS.Signals | 0} signal */
function signalGroup(group, signal, afterTerm = false) {
  try { process.kill(group, signal); return true; } catch (error) {
    if (error.code === 'ESRCH') return false;
    // macOS can report EPERM for a zombie group until it is reaped. Keep polling after a successful SIGTERM.
    if (afterTerm && process.platform === 'darwin' && error.code === 'EPERM') return true;
    throw error;
  }
}

async function waitForGroupExit(/** @type {number} */ group, /** @type {number} */ stopMs) {
  const deadline = performance.now() + stopMs;
  while (signalGroup(group, 0, true)) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) return false;
    await pause(Math.min(50, remaining));
  }
  return true;
}

/** Stops a detached Chrome and waits for its workers as well as the browser process. @param {number} pid */
export async function stopChrome(pid, { stopMs = 5000 } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`invalid Chrome process ID: ${pid}`);
  const group = -pid;
  if (!signalGroup(group, 'SIGTERM') || await waitForGroupExit(group, stopMs)) return;
  if (!signalGroup(group, 'SIGKILL', true) || await waitForGroupExit(group, stopMs)) return;
  throw new Error(`Chrome process group ${pid} did not exit`);
}

export async function stopOwnedChrome(port, pid) {
  try {
    if (pid) await stopChrome(pid);
  } finally {
    await rm(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  }
}

// Returns the Chrome's pid when this profile started it, so a run can stop its own Chrome. A start once took 35 s.
// The launcher owns the process group until it returns the pid to its caller.
export async function startChrome(port, { waitMs = 60000, stopMs = 5000 } = {}) {
  const dir = profileDir(port);
  const pidFile = `${dir}/chrome.pid`;
  if (await chromeUp(port)) { try { return Number(readFileSync(pidFile, 'utf8')); } catch { return null; } }
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chrome found: set CHROME to the path of a Chrome or Chromium binary');
  mkdirSync(dir, { recursive: true });
  const child = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    '--window-size=1880,1000', '--hide-scrollbars=false', '--force-device-scale-factor=1',
    '--disable-features=MacAppCodeSignClone', 'about:blank'],
  { detached: true, stdio: 'ignore', env: { ...process.env, TMPDIR: '/tmp/' } });
  let wrotePidFile = false;
  try {
    let gone = false;
    child.once('exit', () => { gone = true; });
    child.once('error', () => { gone = true; });
    child.unref();
    if (child.pid) {
      writeFileSync(pidFile, String(child.pid));
      wrotePidFile = true;
    }
    const end = performance.now() + waitMs;
    while (!gone) {
      if (await chromeUp(port) && !gone && child.pid) return child.pid;
      const remaining = end - performance.now();
      if (gone || remaining <= 0) break;
      await pause(Math.min(200, remaining));
    }
    throw new Error(gone ? `headless Chrome on ${port} exited before it came up`
      : `headless Chrome on ${port} was not up after ${waitMs / 1000} s, so it was stopped`);
  } catch (error) {
    // Both cleanup steps are best effort so the startup error reaches the caller.
    try { if (child.pid) await stopChrome(child.pid, { stopMs }); } catch {}
    try { if (wrotePidFile) rmSync(pidFile, { force: true }); } catch {}
    throw error;
  }
}
