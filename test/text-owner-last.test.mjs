// "Who owns the words" runs four browsers side by side, and stops none of them while another part still works. Without
// a browser: sleeping Node processes stand in for them (test-support/text-owner-last-parts.mjs). This shows the order,
// and not that the order was why pages stood still in CI.
import { deepEqual, doesNotMatch, equal, match, notEqual, ok } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const PARTS = fileURLToPath(new URL('../test-support/text-owner-last-parts.mjs', import.meta.url));
const NAMES = ['late', 'quick', 'slow', 'throws'];
const lives = (/** @type {number} */ pid) => {
  try { return process.kill(pid, 0); } catch { return false; }
};

/** Runs the four parts. @param {import('node:test').TestContext} t @param {string} [how] */
function parts(t, how = '') {
  const root = mkdtempSync(join(tmpdir(), 'text-owner-last-')), file = join(root, 'said.jsonl');
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const run = spawn(process.execPath, [PARTS], { env: { ...env, PARTS_DIR: root, PARTS_HOW: how } });
  let out = '';
  for (const stream of [run.stdout, run.stderr]) stream.on('data', (part) => { out += part; });
  /** @returns {any[]} */
  const said = () => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((row) => JSON.parse(row)) : [];
  const pids = () => said().flatMap(({ pid }) => pid ? [pid] : []);
  t.after(() => {
    run.kill('SIGKILL');
    for (const pid of pids()) if (lives(pid)) process.kill(-pid, 'SIGKILL');
    rmSync(root, { recursive: true, force: true });
  });
  return { root, run, said, pids, ended: once(run, 'close'), out: () => out };
}

/** No process and no profile folder is left. @param {ReturnType<typeof parts>} at */
async function nothingLeft({ root, pids }) {
  equal(pids().length, 4, 'four were started');
  for (let i = 0; i < 100 && pids().some(lives); i++) await sleep(50);
  deepEqual(pids().filter(lives), []);
  deepEqual(readdirSync(root), ['said.jsonl']);
}

for (const how of ['', 'stuck']) {
  test(`no browser is stopped while a part works${how && ', and one that fails to stop holds up no other'}`,
    { timeout: 60000 }, async (t) => {
      const at = parts(t, how), [code] = await at.ended, said = at.said();
      // The other three are done long before: one at once, one with an error, one out of time.
      deepEqual(said.find(({ alive }) => alive)?.alive, NAMES, 'all four are there when the slow part is done');
      const stopped = said.flatMap((row) => row.stopped ?? []);
      deepEqual([...stopped].sort(), NAMES, 'and then each is stopped once');
      ok(said.findIndex((row) => row.alive) < said.findIndex((row) => row.stopped));
      equal(code, 1);
      match(at.out(), /this part throws/);
      match(at.out(), /timed out after 500ms/);
      (how ? match : doesNotMatch)(at.out(), /quick could not be stopped/);
      await nothingLeft(at);
    });
}

for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  test(`${signal} while one part works leaves no browser`, { timeout: 60000 }, async (t) => {
    const at = parts(t, 'interrupted');
    while (!at.said().some(({ alive }) => alive)) await sleep(50);
    deepEqual(at.pids().filter(lives).length, 4, 'also those of the parts that are done');
    at.run.kill(signal);
    notEqual((await at.ended)[0], 0);
    await nothingLeft(at);
  });
}

test('each part of "who owns the words" starts its browser so', () => {
  const code = readFileSync(new URL('../scripts/text-owner-run.mjs', import.meta.url), 'utf8');
  deepEqual(code.match(/startTestChrome\(.*?, port\)/g), ['startTestChrome(last(t), port)']);
  match(code, /const last = stopsLast\(\);/);
});
