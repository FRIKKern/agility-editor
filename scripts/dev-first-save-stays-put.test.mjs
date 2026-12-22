// The first save of a published page makes its draft, and Paper then says something else about the page. The control
// the author works on must stay where it is all the same: from the first press until the save is confirmed, and for the
// next press at the same place. A page that has a draft already is measured beside it, so that what every save does (a
// picture fetched again when the canvas is drawn) isn't taken for the first save's.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { barkpark } from '../test-support/barkpark-rows.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const ENV = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
const LEAD = 'ui-button[aria-label="Lead paragraph"] [data-slot=button]';
/** How long Barkpark takes for each answer. A first save has two. */
const ANSWER = 250;
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><path d="M0 0h600v400H0z"/></svg>';
const STATES = (process.env.STATES ?? 'published,draft').split(',');

/** Paper over the stand-in for Barkpark. @param {string} state @param {boolean} fetched whether the page's picture
 * comes over the net, each time it is drawn */
async function serve(state, fetched) {
  const section = /** @type {any} */ (createM1Page());
  // A picture whose size isn't known until it is here.
  if (fetched) section.blocks.push({ id: 'photo', type: 'figure', src: '/picture.svg', alt: 'A mark' });
  const doc = { _type: 'page', _updatedAt: '2026-12-01T08:00:00Z', sections: [section], fields: [], values: {} };
  const rows = barkpark({ published: { ...doc, _id: 'story', _rev: 'p1' },
    draft: state === 'draft' ? { ...structuredClone(doc), _id: 'drafts.story', _rev: 'd1' } : null });
  const slow = async (/** @type {any} */ url, /** @type {any} */ init) => {
    await sleep(ANSWER);
    return rows.request(url, init);
  };
  const answer = paperHandler(ENV, /** @type {any} */ (slow));
  const server = createServer(async (req, res) => {
    if (req.url !== '/picture.svg') return void answer(req, res);
    await sleep(200);
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
    res.end(PICTURE);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { rows, url: `http://127.0.0.1:${port}/`,
    close: () => { server.closeAllConnections(); return new Promise((done) => server.close(done)); } };
}

/** Runs in the page: writes down each frame in which the control, or what stands above it, is somewhere else. */
function watch(/** @type {string} */ control) {
  const log = window.stays = /** @type {any} */ ({ frames: [], presses: [] });
  const box = (/** @type {string} */ s) => document.querySelector(s)?.getBoundingClientRect();
  const read = () => ({ top: Math.round((box(control)?.top ?? NaN) * 10) / 10, scroll: Math.round(scrollY),
    header: Math.round(box('header')?.height ?? 0), canvas: Math.round(box('bp-agility')?.height ?? 0),
    said: document.querySelector('#status').textContent });
  addEventListener('pointerdown', (event) => log.presses.push({ on: Boolean(document.querySelector(control)
    ?.contains(/** @type {Node} */ (event.target))), ...read() }), true);
  let last = '';
  const frame = () => {
    const now = read(), key = JSON.stringify(now);
    if (key !== last) { last = key; log.frames.push(now); }
    requestAnimationFrame(frame);
  };
  frame();
}

test('Paper: what the author works on stays put through the first save of a published page', {
  skip: !findChrome(), timeout: 600000,
}, async (t) => {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  // In Chrome a scrolled page is moved back when something above the author changes height. At the top of the page there
  // is nothing to scroll, and not every browser does it.
  const ways = [{ what: 'panel, pointer' }, { what: 'panel, keyboard', keyboard: true },
    { what: 'panel, pointer, picture from the net', fetched: true },
    { what: 'panel, pointer, a browser that doesn’t move a scrolled page back', loose: true },
    { what: 'words on the canvas, from the top of the page', canvas: true }];
  for (const [width, height] of [[1440, 900], [768, 900], [768, 1900], [390, 844]]) for (const way of ways)
    for (const state of STATES) {
      const { what, keyboard = false, fetched = false, loose = false, canvas = false } = way;
      const CONTROL = canvas ? '[data-block-id=p1]' : LEAD;
      await t.test(`${width} × ${height}, ${what}, ${state}`, { timeout: 60000 }, async (t) => {
        const page = await serve(state, fetched), tab = await openTab(port), { send, evaluate } = tab;
        t.after(async () => { await tab.close(); await page.close(); });
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url: page.url });
        await until(() => evaluate(`document.readyState === 'complete' && document.fonts.status === 'loaded'
          && document.querySelector('#status')?.dataset.state === 'ready'
          && [...document.images].every((img) => img.complete)`).catch(() => false), 'the Paper app', 15000);
        await evaluate(`document.querySelector('bp-agility').select(['p1'])`);
        const at = `document.querySelector(${JSON.stringify(CONTROL)})`;
        await until(() => evaluate(`!!${at} && !${at}.hasAttribute('data-disabled')`), 'the control');
        if (loose) await evaluate(`document.documentElement.style.overflowAnchor = 'none'`);
        // As far up as the page can be with the control in the window.
        await evaluate(`scrollTo(0, 0), ${at}.scrollIntoView({ block: 'nearest' })`);
        await sleep(400);
        await evaluate(`(${watch})(${JSON.stringify(CONTROL)})`);
        const start = await evaluate(`(() => { const r = ${at}.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, h: r.height }; })()`);
        assert.ok(start.top >= 0 && start.top + start.h <= height + 1, 'the control is in the window');
        const point = { x: start.x, y: start.y, button: 'left', clickCount: 1 };
        /** At the very place it was before the first press, as a hand that stays there. */
        const press = async () => {
          if (canvas) {
            await evaluate(`document.querySelector('bp-agility').focusBlock('p1')`);
            await tab.key('Enter');
            await until(() => evaluate(`!!document.querySelector('[data-slot=agility-text]')`), 'the text to open');
            await send('Input.insertText', { text: ' More.' });
            await tab.key('Escape');
            return;
          }
          if (keyboard) return tab.key(' ', 'Space');
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });
        };
        const tone = () => evaluate(`(({ tone, text }) => tone + text)(
          document.querySelector('bp-agility').section.blocks[1])`);
        const said = (/** @type {string} */ state) => until(() =>
          evaluate(`document.querySelector('#status').dataset.state === '${state}'`), state, 10000);
        if (keyboard) await evaluate(`${at}.focus({ preventScroll: true })`);
        const tones = [await tone()];
        await press();
        tones.push(await tone());
        await said('pending');
        await press(); // while the first save is on its way
        tones.push(await tone());
        await said('saved');
        await sleep(600);
        await press(); // after it
        tones.push(await tone());
        await said('saved');
        await sleep(600);
        const { frames, presses } = await evaluate('window.stays');
        const focused = await evaluate(`document.activeElement === ${at}`);
        const tops = frames.map((/** @type {any} */ each) => each.top);
        const row = { size: `${width}x${height}`, what, state, start: Math.round(start.top), scroll: frames[0].scroll,
          moved: Math.round(Math.max(...tops.map((/** @type {number} */ top) => Math.abs(top - start.top)))),
          end: Math.round(tops.at(-1) - start.top),
          presses: !keyboard && !canvas ? presses.map((/** @type {any} */ each) => each.on) : null,
          tookEffect: tones.slice(1).map((each, i) => each !== tones[i]), focused,
          header: [...new Set(frames.map((/** @type {any} */ each) => each.header))],
          canvas: [...new Set(frames.map((/** @type {any} */ each) => each.canvas))],
          firstMove: frames.find((/** @type {any} */ each) => Math.abs(each.top - start.top) > 1) ?? null };
        console.log(`STAYS ${JSON.stringify(row)}`);
        // A picture from the net moves the page after every step, on any page: that fault has its own test.
        if (fetched) return;
        assert.ok(row.moved <= 1, `the control moved ${row.moved} px: ${JSON.stringify(row.firstMove)}`);
        assert.deepEqual(row.tookEffect, [true, true, true], 'each press landed on it');
        assert.ok(focused || !keyboard, 'focus stays on it');
      });
    }
});
