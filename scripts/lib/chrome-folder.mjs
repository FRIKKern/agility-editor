// A port's profile folder says who has the port: how it is taken, let go, read and locked. Stopping a Chrome and
// clearing away what a dead run left is chrome-process.mjs.
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync,
  writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The folders where this process has a Chrome.
export const owned = new Map();
export const registry = (dir) => join(dir, 'chrome-owner.json');
export const validPid = (pid) => Number.isSafeInteger(pid) && pid > 1;

// An exit or signal handler can't await, so it sleeps in place between checks.
export const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Removes a folder that was moved aside. A process that was making its clearing lock when the folder moved makes it in
 * the moved one, and when the removal has read the folder by then it ends with ENOTEMPTY. No lock is begun there after
 * the move, so another try or two takes it. @param {string} dir */
export function removeProfile(dir, tries = 10) {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch (error) {
    if (error.code !== 'ENOTEMPTY' || tries <= 1) throw error;
    sleepSync(10);
    removeProfile(dir, tries - 1);
  }
}

/** @param {number} pid @param {NodeJS.Signals | 0} signal */
export function send(pid, signal, afterTerm = false) {
  try { process.kill(pid, signal); return true; } catch (error) {
    if (error.code === 'ESRCH') return false;
    // macOS can report EPERM while a terminated group still contains zombies.
    if (afterTerm && error.code === 'EPERM' && process.platform === 'darwin') return true;
    throw error;
  }
}

// The folder of a port is taken before Chrome starts, and says who has it from its first moment: it is made beside its
// place with its owner's number in it, and renamed into place. A rename onto a folder with something in it fails, so of
// two processes that want the same port one gets it. A port that is not used is let go again, at the latest when the
// process ends. No folder is removed where it stands, where another process could take the place halfway through: it is
// renamed aside first (setAside).
const taken = new Set();
export const holderOf = (dir) => {
  try { return Number(JSON.parse(readFileSync(registry(dir), 'utf8')).owner) || null; } catch { return null; }
};
const letAllGo = () => { for (const dir of [...taken]) letGo(dir); };

/** Takes the folder `dir`. False when somebody has it already, this process too. @param {string} dir */
export function take(dir) {
  const made = mkdtempSync(`${dir}.new-`);
  try {
    writeFileSync(registry(made), JSON.stringify({ owner: process.pid }));
    renameSync(made, dir);
  } catch (error) {
    removeProfile(made);
    // The last two: macOS, when the folder there is renamed aside in the same moment.
    if (['ENOTEMPTY', 'EEXIST', 'ENOTDIR', 'ENOENT', 'EINVAL'].includes(error.code)) return false;
    throw error;
  }
  if (!taken.size) process.on('exit', letAllGo);
  taken.add(dir);
  return true;
}

/** Moves a folder out of its place in one step. Where it is now, or null when it was not there. @param {string} dir */
export function setAside(dir) {
  const aside = mkdtempSync(`${dir}.gone-`);
  try { renameSync(dir, aside); return aside; } catch (error) {
    removeProfile(aside);
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Removes a folder this process has. @param {string} dir */
export function removeOurs(dir) {
  const aside = whose(dir) === 'ours' && setAside(dir);
  if (aside) removeProfile(aside);
}

/** Lets go of a folder taken for a Chrome that never started. @param {string} dir */
export function letGo(dir) {
  // A process started from this one may have its Chrome there by now.
  if (taken.has(dir) && holderOf(dir) === process.pid) removeOurs(dir);
  notTaken(dir);
}

/** @param {string} dir */
export function notTaken(dir) {
  if (taken.delete(dir) && !taken.size) process.removeListener('exit', letAllGo);
}

// A dead run can have had the number that is this process's now.
export const has = (dir) => taken.has(dir) || owned.has(dir);

/** Who has the folder: 'ours', also when the process that started this one took it, 'another' or nobody.
 * @param {string} dir */
export function whose(dir) {
  if (!existsSync(dir)) return null;
  const holder = holderOf(dir);
  return holder === process.ppid || (holder === process.pid && has(dir)) ? 'ours' : 'another';
}

// No folder is made without a name. One whose name is gone or cut short is some broken run's, and gets this long. An
// empty one doesn't: `take` renames straight over it, however young it is.
export const nameless = 60_000;

export const living = (pid) => validPid(pid) && send(pid, 0);

/** What a folder of ours says of itself, or null when it is not one: a link, a file or another user's.
 * @param {string} dir */
export function read(dir) {
  const at = lstatSync(dir), file = lstatSync(registry(dir), { throwIfNoEntry: false });
  if (!at.isDirectory() || at.uid !== process.getuid()) return null;
  if (file && (!file.isFile() || file.uid !== at.uid)) return null;
  const text = file && readFileSync(registry(dir), 'utf8');
  let owner, pid;
  try { ({ owner, pid } = JSON.parse(text)); } catch { /* No name, or half of one. */ }
  // Without `pid` the port was taken, and no Chrome started.
  const named = validPid(owner) && (pid === undefined || validPid(pid));
  return { text, owner, pid, named, since: (file ?? at).mtimeMs };
}

/** Locks a folder to clear it. The lock is a link to its owner's number, so it too has a name from the start. One left
 * by a dead process is never removed, since another may have replaced it by then: the next lock is made after it, in
 * its name. The lock's path, or null when a living process is clearing. @param {string} dir */
export function lockToClear(dir) {
  for (let lock = join(dir, '.reaping-chrome'); ;) {
    try { symlinkSync(String(process.pid), lock); return lock; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const at = lstatSync(lock), by = at.isSymbolicLink() ? Number(readlinkSync(lock)) : 0;
    // A lock from before this one had a name is a folder, and was held for a moment only.
    if (by ? by !== process.pid && living(by) : Date.now() - at.mtimeMs < nameless) return null;
    lock += `.${by}`;
  }
}
