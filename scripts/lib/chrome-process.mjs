import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const staleAfter = 30 * 60_000;
const owned = new Map();
const registry = (dir) => join(dir, 'chrome-owner.json');
const removeProfile = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
const validPid = (pid) => Number.isSafeInteger(pid) && pid > 1;

/** @param {number} pid @param {NodeJS.Signals | 0} signal */
function send(pid, signal, afterTerm = false) {
  try { process.kill(pid, signal); return true; } catch (error) {
    if (error.code === 'ESRCH') return false;
    // macOS can report EPERM while a terminated group still contains zombies.
    if (afterTerm && error.code === 'EPERM' && process.platform === 'darwin') return true;
    throw error;
  }
}

// The folder of a port is taken before Chrome starts: making it is one step, so of two processes that want the same
// port one gets it. It says who has it. A port that is not used is let go again, at the latest when the process ends.
const taken = new Set();
const holderOf = (dir) => {
  try { return Number(JSON.parse(readFileSync(registry(dir), 'utf8')).owner) || null; } catch { return null; }
};
const letAllGo = () => { for (const dir of [...taken]) letGo(dir); };

/** Takes the folder `dir`. False when somebody has it already, this process too. @param {string} dir */
export function take(dir) {
  try { mkdirSync(dir, { mode: 0o700 }); } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
  if (!taken.size) process.on('exit', letAllGo);
  taken.add(dir);
  writeFileSync(registry(dir), JSON.stringify({ owner: process.pid }));
  return true;
}

/** Lets go of a folder taken for a Chrome that never started. @param {string} dir */
export function letGo(dir) {
  if (!taken.delete(dir)) return;
  // A process started from this one may have its Chrome there by now.
  if ([null, process.pid].includes(holderOf(dir))) removeProfile(dir);
  if (!taken.size) process.removeListener('exit', letAllGo);
}

/** Who has the folder: 'ours', also when the process that started this one took it, 'another' or nobody.
 * @param {string} dir */
export function whose(dir) {
  if (!existsSync(dir)) return null;
  return [process.pid, process.ppid].includes(holderOf(dir)) ? 'ours' : 'another';
}

/** Takes the folder of a port that was not drawn. One left over from a dead run is cleared away first. One that a
 * living process has is waited for: two browsers never start on the same port.
 * @param {string} dir @param {{ waitMs: number, signal?: AbortSignal }} how */
export async function takeWhenFree(dir, { waitMs, signal }) {
  for (const end = performance.now() + waitMs; !take(dir);) {
    if (reap(dir, 0)) continue;
    if (performance.now() >= end) {
      throw new Error(`${dir} is taken by process ${holderOf(dir) ?? '(not known)'}, and was not free after ${
        waitMs / 1000} s`);
    }
    await pause(100, undefined, { signal });
  }
}

function groupMembers(pid) {
  const rows = execFileSync('ps', ['-ww', '-axo', 'pid=,pgid=,stat=,command='], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  return rows.split('\n').flatMap((row) => {
    const m = row.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    return m && Number(m[2]) === pid && !m[3].startsWith('Z') ? [{ pid: Number(m[1]), command: m[4] }] : [];
  });
}

function marked(command, dir) {
  const flag = `--user-data-dir=${dir}`;
  return command.endsWith(` ${flag}`) || command.includes(` ${flag} `);
}

async function waitForGroup(pid, stopMs) {
  const deadline = performance.now() + stopMs;
  while (send(-pid, 0, true)) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) return false;
    await pause(Math.min(50, remaining));
  }
  return true;
}

/** Stop the browser and its workers, including when the group leader has already exited. @param {number} pid */
export async function stopChrome(pid, { stopMs = 5000 } = {}) {
  if (!validPid(pid)) throw new Error(`invalid Chrome process ID: ${pid}`);
  if (!send(-pid, 'SIGTERM') || await waitForGroup(pid, stopMs)) return;
  if (!send(-pid, 'SIGKILL', true) || await waitForGroup(pid, stopMs)) return;
  if (!groupMembers(pid).length) return;
  throw new Error(`Chrome process group ${pid} did not exit`);
}

// An exit or signal handler can't await, so it sleeps in place between checks.
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// SIGKILL only queues the group's deaths. A browser not yet gone can still write its profile behind rmSync, and the
// profile then outlives teardown (#933's SIGHUP run). So wait for the group, then remove until the profile is gone.
function killAndRemoveSync(dir, pid, stopMs = 5000) {
  const deadline = performance.now() + stopMs;
  const leader = pid ? groupMembers(pid).find((member) => member.pid === pid) : undefined;
  if (pid && (!leader || marked(leader.command, dir)) && send(-pid, 'SIGKILL', true)) {
    while (groupMembers(pid).length) {
      if (performance.now() > deadline) throw new Error(`Chrome process group ${pid} did not exit`);
      sleepSync(20);
    }
  }
  for (removeProfile(dir); existsSync(dir); removeProfile(dir)) {
    if (performance.now() > deadline) throw new Error('the profile came back after each removal');
    sleepSync(20);
  }
}

function cleanupOnExit() {
  for (const [dir, { child }] of owned) {
    try {
      killAndRemoveSync(dir, child.pid);
    } catch (error) {
      console.error(`Chrome exit cleanup failed for ${dir}: ${error.message}`);
      if (!process.exitCode) process.exitCode = 1;
    }
  }
}

const interrupt = () => exitWithSignal('SIGINT', interrupt);
const terminate = () => exitWithSignal('SIGTERM', terminate);
const hangup = () => exitWithSignal('SIGHUP', hangup);

/** @param {'SIGINT' | 'SIGTERM' | 'SIGHUP'} signal */
function exitWithSignal(signal, handler) {
  cleanupOnExit();
  owned.clear();
  process.removeListener(signal, handler);
  process.kill(process.pid, signal);
}

/** @param {import('node:child_process').ChildProcess} child */
export function ownChrome(dir, child) {
  if (!owned.size) {
    process.on('exit', cleanupOnExit);
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
    process.on('SIGHUP', hangup);
  }
  owned.set(dir, { child, stopping: undefined });
  if (taken.delete(dir) && !taken.size) process.removeListener('exit', letAllGo);
  if (child.pid) {
    writeFileSync(registry(dir), JSON.stringify({ owner: process.pid, pid: child.pid }));
    writeFileSync(join(dir, 'chrome.pid'), String(child.pid));
  }
}

export async function closeOwnedChrome(dir, pid, options = {}) {
  const entry = owned.get(dir);
  if (!entry) letGo(dir);
  if (!entry || entry.child.pid !== pid) return;
  entry.stopping ??= (async () => {
    if (pid) await stopChrome(pid, options);
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    if (owned.get(dir) === entry) owned.delete(dir);
    if (!owned.size) {
      process.removeListener('exit', cleanupOnExit);
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', terminate);
      process.removeListener('SIGHUP', hangup);
    }
  })().catch((error) => {
    entry.stopping = undefined;
    throw error;
  });
  await entry.stopping;
}

// Only reclaim private profiles with our registry, an absent owner and a group carrying the exact profile flag.
export function reapStaleChrome(prefix) {
  const root = dirname(prefix);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith(basename(prefix))) reap(join(root, entry.name), staleAfter);
  }
}

// A folder that says nothing of who made it: its maker died within a moment, or is in that moment now.
const nameless = 60_000;

/** Clears `dir` away when the process that had it is gone, and has been for `age` ms. True when it did.
 * @param {string} dir @param {number} age */
function reap(dir, age) {
  const file = registry(dir);
  try {
    if (!existsSync(file)) {
      const { uid, mtimeMs } = lstatSync(dir);
      if (uid !== process.getuid() || Date.now() - mtimeMs < Math.max(age, nameless)) return false;
      removeProfile(dir);
      return true;
    }
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.uid !== process.getuid() || Date.now() - stat.mtimeMs < age) return false;
    const contents = readFileSync(file, 'utf8');
    // Without `pid` the port was taken, and no Chrome started.
    const { owner, pid } = JSON.parse(contents);
    if (!validPid(owner) || (pid !== undefined && !validPid(pid)) || send(owner, 0)) return false;
    const lock = join(dir, '.reaping-chrome');
    try { mkdirSync(lock); } catch (error) {
      if (error.code === 'EEXIST' || error.code === 'ENOENT') return false;
      throw error;
    }
    let removed = false;
    try {
      if (readFileSync(file, 'utf8') !== contents) return false;
      const members = pid === undefined ? [] : groupMembers(pid);
      const leader = members.find((member) => member.pid === pid);
      const matches = leader ? marked(leader.command, dir) : members.some((m) => marked(m.command, dir));
      if (members.length && !matches) return false;
      if (members.length) send(-pid, 'SIGKILL', true);
      removeProfile(dir);
      removed = true;
    } finally {
      if (!removed) rmSync(lock, { force: true, recursive: true });
    }
    return true;
  } catch (error) {
    // A stale dir that will not go away (busy, not empty) is skipped, never a reason to refuse every start.
    const skip = ['ENOENT', 'ESRCH', 'EACCES', 'EPERM', 'ENOTEMPTY', 'EBUSY'];
    if (!skip.includes(error.code) && !(error instanceof SyntaxError)) throw error;
    return false;
  }
}
