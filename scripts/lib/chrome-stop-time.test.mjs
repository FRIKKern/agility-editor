// A measurement for one draft run, never merged: how long a test's Chrome takes to go, asked (SIGTERM) and not asked
// (SIGKILL), and which of its processes are still there after a second.
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { freePort } from '../../test-support/chrome-env.mjs';
import { startDevServer } from '../dev.mjs';
import { findChrome, startTestChrome } from './chrome.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
const left = (/** @type {number} */ group) => execFileSync('ps', ['-ww', '-axo', 'pgid=,pid=,stat=,args='],
  { encoding: 'utf8' }).split('\n').map((row) => row.trim().split(/\s+/)).filter(([pgid]) => Number(pgid) === group)
  .map(([, , stat, , ...args]) => `${stat} ${(args.find((one) => one.startsWith('--type=')) ?? 'browser')}`);
const there = (/** @type {number} */ group) => { try { process.kill(-group, 0); return true; } catch { return false; } };

for (const signal of /** @type {NodeJS.Signals[]} */ (['SIGTERM', 'SIGKILL'])) {
  for (const what of ['no tab', 'a blank tab', 'the page', 'the page, written in', 'the page, left first']) {
    test(`${signal}, ${what}`, { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const took = [];
      for (let n = 0; n < 4; n++) {
        const port = await freePort(), pid = await startTestChrome(t, port);
        const server = what.startsWith('the page') ? await startDevServer(0) : undefined;
        const tab = what === 'no tab' ? undefined : await openTab(port);
        if (tab && server) {
          await tab.send('Page.enable');
          await tab.send('Page.navigate', { url: server.url });
          while (!(await tab.evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`)
            .catch(() => false))) await pause(25);
          if (what.endsWith('written in')) {
            const [x, y] = await tab.evaluate(`(() => { const { left, top } = document.querySelector(
              '[data-block-id]').getBoundingClientRect(); return [left + 12, top + 12]; })()`);
            for (const clickCount of [1, 2]) {
              for (const type of ['mousePressed', 'mouseReleased']) {
                await tab.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
              }
            }
            await pause(300);
            await tab.send('Input.insertText', { text: 'One' });
          }
          if (what.endsWith('left first')) {
            await tab.send('Page.navigate', { url: 'about:blank' });
            await pause(200);
          }
        }
        await tab?.close();
        const begin = performance.now();
        process.kill(-Number(pid), signal);
        let told = false;
        while (there(Number(pid)) && performance.now() - begin < 12000) {
          if (!told && performance.now() - begin > 1000) {
            told = true;
            t.diagnostic(`after 1 s: ${left(Number(pid)).join(' · ')}`);
          }
          await pause(10);
        }
        took.push(Math.round(performance.now() - begin));
        if (there(Number(pid))) process.kill(-Number(pid), 'SIGKILL');
        await server?.close();
      }
      t.diagnostic(`STOP ${signal}, ${what}: ${took.join(' ')} ms`);
    });
  }
}
