// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/lib/chrome.mjs
// Adapted: lines reflowed to 120 characters, the profile folder renamed, findChrome() added (CHROME or the usual
// install paths, null when none is there) and the oracle login note dropped.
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
  try { return (await fetch(`http://127.0.0.1:${port}/json/version`)).ok; } catch { return false; }
};

// The profile folder for a port. Every pid file for that Chrome (chrome.pid) lives in it.
export const profileDir = (port) => `/tmp/agility-editor-chrome-${port}`;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function stopOwnedChrome(port, pid) {
  try {
    if (!pid) return;
    const signal = (name) => {
      try { process.kill(-pid, name); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    signal('SIGTERM');
    for (let i = 0; i < 50; i++) {
      try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return; throw error; }
      await pause(100);
    }
    signal('SIGKILL');
  } finally {
    await rm(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  }
}

// Returns the Chrome's pid when this profile started it, so a run can stop its own Chrome. A start once took 35 s.
// If it isn't up in time this call stops what it started and then throws: an error here never leaves a Chrome running.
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
  child.unref();
  let gone = false;
  child.on('exit', () => { gone = true; });
  child.on('error', () => { gone = true; });
  if (child.pid) writeFileSync(pidFile, String(child.pid));
  const end = Date.now() + waitMs;
  while (!gone && Date.now() < end && !(await chromeUp(port))) await pause(200);
  if (!gone && await chromeUp(port)) return child.pid;
  const exited = gone;
  if (!gone) {
    child.kill('SIGTERM');
    const stopBy = Date.now() + stopMs;
    while (!gone && Date.now() < stopBy) await pause(100);
    if (!gone) child.kill('SIGKILL');
  }
  rmSync(pidFile, { force: true });
  throw new Error(exited ? `headless Chrome on ${port} exited before it came up`
    : `headless Chrome on ${port} was not up after ${waitMs / 1000} s, so it was stopped`);
}
