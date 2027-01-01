// A measurement, not for merging: what it costs to open the dev page, as it is and with its files as one.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ServerResponse } from 'node:http';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { loadBarkuiAssets, PARTS, resolveAsset } from './lib/barkui-serve.mjs';
import { startTestChrome } from './lib/chrome.mjs';
import { oneFile } from './lib/one-file.mjs';

const ROUNDS = 10;
const TYPE = 'text/javascript; charset=utf-8';
/** CPU milliseconds used so far by the processes of one group, 0 where there is no /proc. @param {number} group */
function used(group) {
  let ticks = 0;
  try {
    for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
      try {
        const at = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
        if (Number(at[2]) === group) ticks += Number(at[11]) + Number(at[12]);
      } catch { /* it ended meanwhile */ }
    }
  } catch { return 0; }
  return ticks * 10;
}
// Chrome keeps the files from one opening to the next, both ways, as the tests do in CI.
const { writeHead } = ServerResponse.prototype;
ServerResponse.prototype.writeHead = /** @type {any} */ (function (/** @type {any} */ status, /** @type {any} */ head) {
  const kept = /javascript|css/.test(head?.['content-type']) && { 'cache-control': 'max-age=3600' };
  return writeHead.call(/** @type {any} */ (this), status, { ...head, ...kept });
});
const middle = (/** @type {number[]} */ list) => Math.round([...list].sort((a, b) => a - b)[list.length >> 1]);

test('what it costs to open the page', { timeout: 600_000 }, async (t) => {
  const begin = performance.now();
  const files = await oneFile(loadBarkuiAssets(new URL('..', import.meta.url).pathname, PARTS),
    ['/barkui/boot.js', '/src/element/standalone.js']);
  t.diagnostic(`# measure one-file build ${Math.round(performance.now() - begin)} ms, ${files.size} files`);
  /** @type {Record<string, { wall: number[], chrome: number[], node: number[] }>} */ const all = {};
  const one = (/** @type {any} */ assets, /** @type {string} */ path) => {
    const body = files.get(path);
    return body === undefined ? resolveAsset(assets, path) : { type: TYPE, body };
  };
  for (let round = 0; round < ROUNDS; round++) for (const way of round % 2 ? ['one', 'many'] : ['many', 'one']) {
    await t.test(`${way} ${round}`, async (t) => {
      const port = await freePort(), chrome = await startTestChrome(t, port);
      assert.ok(chrome);
      // The second server has files of its own to Chrome, which is up already then.
      for (const first of ['new Chrome', 'same Chrome']) {
        const server = await startDevServer(0, undefined, way === 'one' ? one : undefined);
        const tab = await openTab(port, { timeoutMs: 20000 });
        try {
          for (const time of [first, 'again', 'again']) {
            const before = [performance.now(), used(chrome), process.cpuUsage()];
            await tab.send('Page.navigate', { url: server.url });
            let ready = false;
            for (const end = performance.now() + 20000; !ready && performance.now() < end; await setTimeout(20))
              ready = await tab.evaluate(`document.readyState === 'complete'
                && document.querySelector('bp-agility')?.readOnly === false
                && performance.timeOrigin > ${Date.now() - Math.round(performance.now() - Number(before[0])) - 5}`)
                .catch(() => false);
            assert.ok(ready, 'the page is open');
            const wall = performance.now() - Number(before[0]);
            await setTimeout(300);
            const node = process.cpuUsage(/** @type {NodeJS.CpuUsage} */ (before[2]));
            const row = all[`${way.padEnd(4)} ${time}`] ??= { wall: [], chrome: [], node: [] };
            row.wall.push(wall);
            row.chrome.push(used(chrome) - Number(before[1]));
            row.node.push((node.user + node.system) / 1000);
          }
        } finally { await tab.close(); await server.close(); }
      }
    });
  }
  for (const [name, row] of Object.entries(all).sort())
    t.diagnostic(`# measure page ${name.padEnd(17)} ${Object.entries(row).map(([what, list]) =>
      `${what} ${middle(list)} (${Math.round(Math.min(...list))}-${Math.round(Math.max(...list))})`).join('  ')}`);
});
