// The author works in a panel under the canvas while the page is saved. A step draws the canvas anew, and its
// picture may be fetched again: the panel must stay where it was all the same, on a wide window and on a phone.
import { equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const button = (/** @type {string} */ name) => `#field-binding ui-button[aria-label="${name}"] [data-slot=button]`;
const LEAD = button('Lead paragraph'), CREATE = button('Add field and fill this block');
const STOP = button('Stop filling this block'), SUMMARY = '#field-binding [data-slot=agility-current-binding]';
const HISTORY = '[data-slot=agility-history-panel] h2';
const PICTURES = '[...document.images].every((img) => img.complete)';

async function until(read, matches, what) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`${what}: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('a panel stays where the author works in it when a step is saved', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  const url = new URL('/api/draft', server.url);
  const draft = await (await fetch(url)).json();
  // A picture whose size isn't stored.
  draft.section.blocks.push({ id: 'photo', type: 'figure', src: '/favicon.svg', alt: 'A mark' });
  equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, key } = tab;
  await send('Network.enable');
  const slow = (/** @type {number} */ latency) => send('Network.emulateNetworkConditions',
    { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 });

  for (const [width, height] of [[1280, 1400], [390, 844]]) {
    await t.test(`${width} px`, async (at) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await slow(0);
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      const ready = `document.readyState === 'complete' && document.fonts.status === 'loaded'
        && document.querySelector('bp-agility')?.readOnly === false && ${PICTURES}`;
      await until(() => evaluate(ready).catch(() => false), Boolean, 'the editor');
      // A picture then takes longer than a frame to come, as over a network.
      await slow(200);
      await evaluate("document.querySelector('bp-agility').select(['p1'])");

      const look = (/** @type {string} */ selector) => evaluate(`(() => {
        const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.bottom]; };
        const [top, bottom] = box(${JSON.stringify(selector)});
        return { top, bottom, history: box('${HISTORY}')[0],
          focused: document.activeElement === document.querySelector(${JSON.stringify(selector)}) };
      })()`);
      /** What the page looks like once nothing moves any more. @param {string} selector */
      const rest = async (selector) => {
        let before = '';
        return until(async () => (await evaluate(ready)) && look(selector), (now) => {
          const still = now && JSON.stringify(now) === before;
          before = JSON.stringify(now);
          return still;
        }, `${selector} at rest`);
      };
      /** Takes a step from the panel and waits until it is saved and drawn. */
      const saved = async (/** @type {() => Promise<unknown>} */ step) => {
        const rev = await evaluate("document.querySelector('bp-agility').rev");
        await step();
        await until(() => evaluate("document.querySelector('bp-agility').rev"), (now) => now !== rev, 'the save');
      };
      const inWindow = (/** @type {{ top: number, bottom: number }} */ box, /** @type {string} */ what) => {
        at.diagnostic(`${what}: ${Math.round(box.top)} of ${height} px`);
        ok(box.top >= 0 && box.bottom <= height, `${what} is at ${box.top}, outside a window ${height} px high`);
      };
      const taken = async (/** @type {string} */ what, /** @type {() => Promise<unknown>} */ step) => {
        await saved(step);
        const now = await rest(LEAD);
        inWindow(now, what);
        equal(now.focused, true, `${what}: focus stays on the button`);
        return now;
      };

      await evaluate(`document.querySelector(${JSON.stringify(LEAD)}).scrollIntoView({ block: 'center' })`);
      const was = await rest(LEAD);
      // A lead paragraph is a little taller, so only the way back ends exactly where it began.
      await taken('Lead paragraph', () => pressWhenStill(tab, LEAD));
      const now = await taken('Undo by key', () => key('z', 'KeyZ', 2));
      at.diagnostic(`there and back: ${was.top} to ${now.top}, History ${was.history} to ${now.history}`);
      ok(Math.abs(now.top - was.top) <= 1, `the button moved from ${was.top} to ${now.top}`);
      ok(Math.abs(now.history - was.history) <= 1, `History moved from ${was.history} to ${now.history}`);

      for (const [label, text] of [['Field name', `summary${width}`], ['Field title', `Summary ${width}`]]) {
        await evaluate(`document.querySelector('#field-binding input[aria-label="${label}"]').focus()`);
        await send('Input.insertText', { text });
      }
      await evaluate(`document.querySelector(${JSON.stringify(CREATE)}).scrollIntoView({ block: 'center' })`);
      await saved(() => pressWhenStill(tab, CREATE));
      const stop = await rest(STOP);
      inWindow(stop, 'Stop filling, after Add field');
      equal(stop.focused, true);
      await saved(() => pressWhenStill(tab, STOP));
      const line = await rest(SUMMARY);
      inWindow(line, 'the line, after Stop filling');
      equal(line.focused, true);
    });
  }

  await t.test('a picture that has another shape now takes its own once it is there', async () => {
    await slow(200);
    const [held, shown] = await evaluate(`(async () => {
      const { buildFigure } = await import('/src/canvas/figure.js');
      const draw = () => buildFigure(document, { type: 'figure', src: '/favicon.svg?now', alt: '' });
      const before = draw().querySelector('img');
      Object.defineProperties(before, { naturalWidth: { value: 800 }, naturalHeight: { value: 200 } });
      before.dispatchEvent(new Event('load'));
      const figure = draw(), img = figure.querySelector('img');
      figure.style.cssText = 'width: 400px; margin: 0';
      document.body.append(figure);
      const held = img.getBoundingClientRect().height;
      await new Promise((done, failed) => { img.onload = done; img.onerror = failed; });
      return [held, img.getBoundingClientRect().height];
    })()`);
    equal(held, 100, 'the room it had');
    equal(shown, 400, 'its own shape');
  });
});
