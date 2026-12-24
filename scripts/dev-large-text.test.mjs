// Room for the canvas at large text, in headless Chrome against the dev server, light and dark.
// At 1440 × 900 with 200 % text (Chrome's font size at 32 px) the canvas starts in the window's top half;
// at 390 it still does. At 1280 px and 400 % zoom (320 × 200) nothing is cut off. In each, Tab reaches
// every control before the canvas, each one ringed, whole in the window and on top. Publish request is
// as wide as its button and stands right after Check page, on its row, and no reason it gives moves
// anything, an empty page's neither.
// With AGILITY_EVIDENCE_DIR set it saves large-text-<width>-<font>-<scheme>.png there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

const BLOCK = '[data-slot=agility-canvas] [data-slot=agility-block]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const MORE = '#more ui-popover-trigger > button';
// Every reason Publish request gives beside Check page (bar.js, proof.js, history-view.js).
const REASONS = ['Run Check page first', 'Waiting for Check page', 'Check page couldn’t run. Try again.',
  'Finish the current edit first', 'Fix the issue in Proof first', 'Fix the issues in Proof first',
  'Retry save first', 'The editor is read-only'];

const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const READY = `document.readyState === 'complete' && document.fonts.status === 'loaded'
  && document.querySelector('bp-agility')?.readOnly === false && !!${q(BLOCK)}`;

// The canvas top, and every control in the header and the editor's bar that is drawn past the window's sides.
const LAYOUT = `(() => {
  const width = document.documentElement.clientWidth;
  const cut = [...document.querySelectorAll('.top :is(a, button, [role=radio]), bp-agility > [data-slot=agility-bar] '
    + ':is(button, [role=radio])')].filter((el) => el.checkVisibility()).filter((el) => {
    const box = el.getBoundingClientRect();
    return box.left < -0.5 || box.right > width + 0.5;
  }).map((el) => el.textContent.trim());
  return { top: ${q(BLOCK)}.closest('[data-slot=agility-canvas]').getBoundingClientRect().top, height: innerHeight,
    cut, sideways: document.documentElement.scrollWidth - width };
})()`;

// The focused control: its name, whether it is ringed, whole in the window and on top at its centre.
const STOP = `(() => {
  const el = document.activeElement;
  const box = el.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return { name: el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 30), block: el.matches(${
  JSON.stringify(BLOCK)}), ringed: el.matches(':focus-visible'), whole: box.top >= -0.5 && box.left >= -0.5
    && box.bottom <= innerHeight + 0.5 && box.right <= document.documentElement.clientWidth + 0.5,
    onTop: !!hit && (el === hit || el.contains(hit) || hit.contains(el)) };
})()`;

/** @typedef {{ send: (method: string, params?: object) => Promise<any>, evaluate: (code: string) => Promise<any>,
 *   key: (key: string) => Promise<void>, server: { url: string } }} Tab */
/** @param {Tab} tab */
async function load(tab, { width = 1440, height = 900, font = 16, scheme = 'light' }) {
  const { send, evaluate } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
  assert.equal((await send('Page.navigate', { url: tab.server.url })).errorText, undefined);
  for (let i = 0; i < 400 && !(await evaluate(READY).catch(() => false)); i++) await pause(50);
  assert.ok(await evaluate(READY), 'the editor is ready');
  await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
}

const CASES = [
  { width: 1440, height: 900, font: 32, half: true },
  // 1280 × 800 at 400 % zoom lays out as 320 × 200.
  { width: 320, height: 200, font: 16, half: false },
  { width: 390, height: 844, font: 16, half: true },
];

for (const { width, height, font, half } of CASES) {
  for (const scheme of ['light', 'dark']) {
    test(`at ${width} × ${height} with ${font * 100 / 16} % text (${scheme}) the canvas has room and Tab reaches it`, {
      skip: !findChrome(), timeout: 120000,
    }, async (t) => {
      const tab = await journeyTab(t);
      await load(tab, { width, height, font, scheme });
      const layout = await tab.evaluate(LAYOUT);
      if (half) assert.ok(layout.top <= layout.height / 2, `the canvas starts at ${layout.top} of ${layout.height}`);
      assert.deepEqual(layout.cut, [], 'no control is cut off at the sides');
      assert.ok(layout.sideways <= 0, `the page scrolls ${layout.sideways} px sideways`);
      await saveEvidence(tab, `large-text-${width}-${font}-${scheme}`);
      // Tab from the top to the canvas: every stop ringed, whole and on top.
      const stops = [];
      for (let i = 0; i < 40; i++) {
        await tab.key('Tab');
        await pause(80);
        const stop = await tab.evaluate(STOP);
        if (stop.block) break;
        stops.push(stop);
      }
      assert.ok(stops.length >= 5 && stops.length < 40, `Tab reaches the canvas after ${stops.length} stops`);
      const hidden = stops.filter((stop) => !stop.ringed || !stop.whole || !stop.onTop);
      assert.deepEqual(hidden, [], 'every stop is ringed, whole in the window and on top');
    });
  }
}

test('Publish request is as wide as its button, right after Check page, and no reason it gives moves anything', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await journeyTab(t);
  for (const [width, font] of [[1024, 16], [1152, 16], [1280, 16], [390, 16], [768, 16], [1440, 16], [1440, 32]]) {
    await load(tab, { width, font });
    const read = () => tab.evaluate(`(() => {
      const button = ${q(PUBLISH)}.getBoundingClientRect();
      const check = ${q('#check [data-slot=button]')}.getBoundingClientRect();
      const host = ${q('[data-slot=agility-publish]')}.getBoundingClientRect();
      return { gap: button.left - check.right, wider: host.width - button.width,
        rowGap: parseFloat(getComputedStyle(${q('#check')}.parentElement).columnGap),
        out: parseFloat(getComputedStyle(${q(PUBLISH)}).left) || 0,
        drawn: [check.width > 0, button.width > 0], sameRow: Math.abs(check.top - button.top) < 1,
        header: document.querySelector('.top').getBoundingClientRect().height,
        canvas: ${q(BLOCK)}?.closest('[data-slot=agility-canvas]').getBoundingClientRect().top };
    })()`);
    const start = await read();
    // In little room the next step stands alone (dev-top-row.test.mjs).
    if (width * 16 / font >= 1000) {
      assert.ok(start.sameRow, `at ${width}, Check page is on Publish request's row`);
      // The row's gap, and as a word it ends at the page's edge, its unseen edge outside that.
      assert.ok(start.gap > 0 && Math.abs(start.gap - start.rowGap - start.out) <= 0.5,
        `at ${width}, Check page is ${start.gap} px from it, the gap is ${start.rowGap} and ${start.out}`);
      assert.ok(Math.abs(start.wider) <= 0.5, `at ${width}, its place is ${start.wider} px wider than the button`);
    } else assert.deepEqual(start.drawn, [true, false], `at ${width}, Check page stands alone before the check`);
    for (const reason of REASONS) {
      await tab.evaluate(`document.getElementById(${q(PUBLISH)}.getAttribute('aria-describedby')).textContent = ${
        JSON.stringify(reason)}`);
      const now = await read();
      assert.deepEqual([now.header, now.canvas], [start.header, start.canvas],
        `at ${width}, "${reason}" moves nothing`);
    }
    // An empty page: the note the bar itself writes, not one set here, leaves the header as it was.
    await tab.evaluate(`(() => {
      const editor = document.querySelector('bp-agility'), section = editor.section;
      section.blocks = [];
      for (const frame of Object.values(section.layout.frames)) if (frame.places) frame.places = {};
      editor.section = section;
    })()`);
    await tab.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const empty = await read();
    const said = await tab.evaluate(`document.querySelector('[data-slot=agility-publish] small').textContent`);
    assert.match(said, /Start again/, `at ${width}, the empty page's reason names Start again`);
    assert.equal(empty.header, start.header, `at ${width}, the empty page's reason leaves the header as it was`);
  }
});

// UI SDK draws a popover 10 to 20 rem wide, 320 px or more at 200 % text: More's ran to x 336 in a 320 px window.
test('at 320 × 640 with 200 % text More\'s popover, and the ring in it, stay 16 px inside the window', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await journeyTab(t);
  const { press } = keyboard(tab.send);
  const SHOWN = `[...document.querySelectorAll('[data-slot=popover-content]')].find((el) => el.checkVisibility())`;
  for (const scheme of ['light', 'dark']) {
    await load(tab, { width: 320, height: 640, font: 32, scheme });
    await tab.evaluate(`${q(MORE)}.scrollIntoView({ block: 'nearest' }); ${q(MORE)}.focus()`);
    await press('Enter');
    const IN = `document.activeElement?.closest('[data-slot=popover-content]')`;
    for (let i = 0; i < 100 && !(await tab.evaluate(`!!${SHOWN}`)); i++) await pause(50);
    if (!(await tab.evaluate(`!!${IN}`))) await press('Tab');
    await tab.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const open = await tab.evaluate(`(() => {
      const box = ${SHOWN}.getBoundingClientRect();
      const ring = document.activeElement.getBoundingClientRect();
      return { left: box.left, right: box.right, width: innerWidth, inside: !!${IN},
        ring: [ring.left - 8, ring.right + 8], ringed: document.activeElement.matches(':focus-visible') };
    })()`);
    await saveEvidence(tab, `more-320-200-${scheme}`);
    assert.ok(open.left >= 16 && open.right <= open.width - 16,
      `${scheme}: the popover runs ${open.left}–${open.right} in a ${open.width} px window`);
    assert.ok(open.inside && open.ringed && open.ring[0] >= 0 && open.ring[1] <= open.width,
      `${scheme}: focus in the popover is ringed, its ring ${open.ring} inside the window`);
  }
  // At 1440 with 100 % text it is as wide as what is in it, over UI SDK's 10 rem and well under its 20.
  await load(tab, {});
  await tab.evaluate(`${q(MORE)}.focus()`);
  await press('Enter');
  for (let i = 0; i < 100 && !(await tab.evaluate(`!!${SHOWN}`)); i++) await pause(50);
  const wide = await tab.evaluate(`${SHOWN}.getBoundingClientRect().width`);
  assert.ok(wide >= 160 && wide <= 224, `${wide}`);
});
