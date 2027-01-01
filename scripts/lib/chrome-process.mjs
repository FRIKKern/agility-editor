import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readlinkSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import {
  has, holderOf, letGo, living, lockToClear, nameless, notTaken, owned, read, registry, removeProfile, send, setAside,
  sleepSync, take, validPid, whose,
} from './chrome-folder.mjs';

const staleAfter = 30 * 60_000;

/** Takes the folder of a port that was not drawn. One left over from a dead run is cleared away first. One that a
 * living process has is waited for: two browsers never start on the same port.
 * @param {string} dir @param {{ waitMs: number, signal?: AbortSignal }} how */
export async function takeWhenFree(dir, { waitMs, signal }) {
  for (const end = performance.now() + waitMs; !take(dir);) {
    if (reap(dir, 0)) continue;
    if (performance.now() >= end) {
      throw new Error(`${dir} is taken by process ${holderOf(dir) ?? '(not known)'}, and was not free after ${
        waitMs / 1000} s. If that is no test run, the folder is left over from a dead one: remove it by hand`);
    }
    await pause(100, undefined, { signal });
  }
}

/** The living processes of a group, or all of them. @param {number} [group] */
function groupMembers(group) {
  const rows = execFileSync('ps', ['-ww', '-axo', 'pid=,pgid=,stat=,command='], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  return rows.split('\n').flatMap((row) => {
    const m = row.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m || m[3].startsWith('Z') || ![undefined, Number(m[2])].includes(group)) return [];
    return [{ pid: Number(m[1]), command: m[4] }];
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

/** Stop the browser and its workers, including when the group leader has already exited. On GitHub's Linux machines a
 * headless Chrome that is asked to go was still there after 5 s, each of 20 times (#1415), and was then killed: so on
 * Linux it is not waited for. What it would have written is thrown away with its profile. @param {number} pid */
export async function stopChrome(pid, { stopMs = 5000, askMs = process.platform === 'linux' ? 0 : stopMs } = {}) {
  if (!validPid(pid)) throw new Error(`invalid Chrome process ID: ${pid}`);
  if (!send(-pid, 'SIGTERM') || await waitForGroup(pid, askMs)) return;
  if (!send(-pid, 'SIGKILL', true) || await waitForGroup(pid, stopMs)) return;
  if (!groupMembers(pid).length) return;
  throw new Error(`Chrome process group ${pid} did not exit`);
}

// SIGKILL only queues the group's deaths. A browser not yet gone can still write its profile behind rmSync, and the
// profile then outlives teardown (#933's SIGHUP run). So wait for the group, then remove until the profile is gone.
function killSync(pid, deadline) {
  for (let left = send(-pid, 'SIGKILL', true); left && groupMembers(pid).length; sleepSync(20)) {
    if (performance.now() > deadline) return false;
  }
  return true;
}

function killAndRemoveSync(dir, entry, stopMs = 5000) {
  const deadline = performance.now() + stopMs, { pid } = entry.child;
  const leader = pid ? groupMembers(pid).find((member) => member.pid === pid) : undefined;
  if (pid && (!leader || marked(leader.command, dir)) && !killSync(pid, deadline)) {
    throw new Error(`Chrome process group ${pid} did not exit`);
  }
  if (whose(dir) === 'ours') entry.aside ??= setAside(dir);
  if (!entry.aside) return;
  for (removeProfile(entry.aside); existsSync(entry.aside); removeProfile(entry.aside)) {
    if (performance.now() > deadline) throw new Error('the profile came back after each removal');
    sleepSync(20);
  }
}

function cleanupOnExit() {
  for (const [dir, entry] of owned) {
    try {
      killAndRemoveSync(dir, entry);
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
  owned.set(dir, { child, stopping: undefined, aside: undefined });
  notTaken(dir);
  if (child.pid) {
    // In one step too: a process killed here leaves no half of a name.
    writeFileSync(`${registry(dir)}.new`, JSON.stringify({ owner: process.pid, pid: child.pid }));
    renameSync(`${registry(dir)}.new`, registry(dir));
    writeFileSync(join(dir, 'chrome.pid'), String(child.pid));
  }
}

export async function closeOwnedChrome(dir, pid, options = {}) {
  const entry = owned.get(dir);
  if (!entry) letGo(dir);
  if (!entry || entry.child.pid !== pid) return;
  entry.stopping ??= (async () => {
    if (pid) await stopChrome(pid, options);
    if (whose(dir) === 'ours') entry.aside ??= setAside(dir);
    if (entry.aside) removeProfile(entry.aside);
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

/** Clears `dir` away when the process that had it is gone, and has been for `age` ms. True when it did.
 * @param {string} dir @param {number} age */
function reap(dir, age) {
  try {
    const { text, owner, pid, named, since } = read(dir) ?? {};
    if (since === undefined || Date.now() - since < (named ? age : Math.max(age, nameless))) return false;
    if (owner === process.pid ? has(dir) : living(owner)) return false;
    // Without a name there is no number to stop its Chrome by, so one that still runs is left alone.
    if (!named && groupMembers().some((m) => marked(m.command, dir))) return false;
    const lock = lockToClear(dir);
    if (!lock) return false;
    let aside;
    try {
      // With the lock in it, nobody else moves the folder. It can still be a new one, put here since it was read.
      if (read(dir)?.text !== text) return false;
      const members = named && pid ? groupMembers(pid) : [];
      const leader = members.find((member) => member.pid === pid);
      const matches = leader ? marked(leader.command, dir) : members.some((m) => marked(m.command, dir));
      if (members.length && !matches) return false;
      if (members.length && !killSync(pid, performance.now() + 5000)) return false;
      aside = setAside(dir);
    } finally {
      if (!aside && readlinkSync(lock) === String(process.pid)) rmSync(lock, { force: true });
    }
    // The place is free now. What can't be removed is said, and a later start tries again, as with any leftover.
    try { if (aside) removeProfile(aside); } catch (error) {
      console.error(`${aside} was moved out of the way but could not be removed: ${error.message}`);
    }
    return true;
  } catch (error) {
    // A stale dir that will not go away (busy, not empty) is skipped, never a reason to refuse every start.
    const skip = ['ENOENT', 'ESRCH', 'EACCES', 'EPERM', 'ENOTEMPTY', 'EBUSY', 'EINVAL', 'ENOTDIR'];
    if (!skip.includes(error.code)) throw error;
    return false;
  }
}
