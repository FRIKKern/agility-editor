// Run by test/text-owner-last.test.mjs: four parts side by side as in scripts/text-owner-run.mjs. Each has a Node
// process that sleeps where the real ones have a browser, and it is owned and stopped by the same code.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { closeOwnedChrome, ownChrome } from '../scripts/lib/chrome-process.mjs';
import { stopsLast } from './text-owner-last.mjs';

const { PARTS_DIR: root, PARTS_HOW: how } = process.env;
const say = (/** @type {object} */ row) => appendFileSync(join(root, 'said.jsonl'), `${JSON.stringify(row)}\n`);
/** @type {Map<string, number>} */ const pids = new Map();
const alive = () => [...pids].filter(([, pid]) => {
  try { return process.kill(pid, 0); } catch { return false; }
}).map(([name]) => name).sort();

/** @param {import('node:test').TestContext} t @param {string} name */
function start(t, name) {
  const dir = join(root, name);
  mkdirSync(dir);
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', `--user-data-dir=${dir}`],
    { detached: true, stdio: 'ignore' });
  ownChrome(dir, child);
  child.unref();
  pids.set(name, child.pid);
  say({ started: name, pid: child.pid });
  t.after(async () => {
    await closeOwnedChrome(dir, child.pid);
    say({ stopped: name });
    if (how === 'stuck' && name === 'quick') throw new Error('quick could not be stopped');
  });
}

/** What each part does with its browser. @type {Record<string, () => unknown>} */
const WORK = {
  quick() {},
  throws() { throw new Error('this part throws'); },
  // It never ends, and runs out of time.
  late: () => new Promise(() => {}),
  async slow() {
    await sleep(2500);
    say({ alive: alive() });
    if (how === 'interrupted') await sleep(60000);
  },
};
describe('parts', { concurrency: 4 }, () => {
  const last = stopsLast();
  for (const [name, work] of Object.entries(WORK)) {
    test(name, { timeout: name === 'late' ? 500 : 90000 }, async (t) => {
      start(last(t), name);
      await work();
    });
  }
});
