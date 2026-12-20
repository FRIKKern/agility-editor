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
  for (; false;) { // MUTANT: the exit handler never removes the profile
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
  if (child.pid) {
    writeFileSync(registry(dir), JSON.stringify({ owner: process.pid, pid: child.pid }));
    writeFileSync(join(dir, 'chrome.pid'), String(child.pid));
  }
}

export async function closeOwnedChrome(dir, pid, options = {}) {
  const entry = owned.get(dir);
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
    if (!entry.isDirectory() || !entry.name.startsWith(basename(prefix))) continue;
    const dir = join(root, entry.name);
    const file = registry(dir);
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.uid !== process.getuid() || Date.now() - stat.mtimeMs < staleAfter) continue;
      const contents = readFileSync(file, 'utf8');
      const { owner, pid } = JSON.parse(contents);
      if (!validPid(owner) || !validPid(pid) || send(owner, 0)) continue;
      const lock = join(dir, '.reaping-chrome');
      try { mkdirSync(lock); } catch (error) {
        if (error.code === 'EEXIST' || error.code === 'ENOENT') continue;
        throw error;
      }
      let removed = false;
      try {
        if (readFileSync(file, 'utf8') !== contents) continue;
        const members = groupMembers(pid);
        const leader = members.find((member) => member.pid === pid);
        const matches = leader ? marked(leader.command, dir) : members.some((m) => marked(m.command, dir));
        if (members.length && !matches) continue;
        if (members.length) send(-pid, 'SIGKILL', true);
        removeProfile(dir);
        removed = true;
      } finally {
        if (!removed) rmSync(lock, { force: true, recursive: true });
      }
    } catch (error) {
      // A stale dir that will not go away (busy, not empty) is skipped, never a reason to refuse every start.
      const skip = ['ENOENT', 'ESRCH', 'EACCES', 'EPERM', 'ENOTEMPTY', 'EBUSY'];
      if (!skip.includes(error.code) && !(error instanceof SyntaxError)) throw error;
    }
  }
}
