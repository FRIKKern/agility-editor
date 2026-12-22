// Reflow (WCAG 1.4.10): at 320 px wide, which is also 1280 px at 400 % zoom, nothing on the editor's page scrolls
// sideways. Not the page, not the editor around the canvas, and no element drawn past the window's right edge. The
// canvas fits the window and its width line says so. Light and dark, with a block selected and without.
// At 200 % text (Chrome's font size at 32 px), at 320 and 390, the field-binding panel a selected block brings fits
// the window, and "Live page" stays one box beside or under the editor's name. (The surface switch's own overflow
// there is #515's; once it lands the whole page can be held to nothing sideways at 200 % too.) There Tab and Shift+Tab
// through the inspector sheet find every stop with its ring, whole and on top, never under the Apply row (2.4.11).
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { keyboard, SEEN } from './lib/keyboard-journey.mjs';

const BLOCK = 'bp-agility [data-slot=agility-canvas] [data-slot=agility-block]';

async function until(read, what) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await read().catch(() => false)) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

// Every shown element under `root` that scrolls sideways or is drawn past the window's edge, outside a clipped box.
const sideways = (root = 'body') => `(() => {
  const width = document.documentElement.clientWidth;
  const name = (el) => el.localName + (el.id ? '#' + el.id : '') + (el.dataset.slot ? '[' + el.dataset.slot + ']' : '');
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== 'visible' || s.clipPath !== 'none') return true;
    }
    return false;
  };
  const found = [];
  if (${root === 'body'} && document.documentElement.scrollWidth > width) found.push('the page');
  for (const el of document.querySelectorAll(${JSON.stringify(root === 'body' ? 'body *' : `${root}, ${root} *`)})) {
    if (!el.checkVisibility() || getComputedStyle(el).position === 'fixed') continue;
    const s = getComputedStyle(el); const box = el.getBoundingClientRect();
    const out = box.width > 1 && (box.right > width + 1 || box.left < -1);
    const scrolls = ['auto', 'scroll'].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (scrolls) found.push(name(el) + ' scrolls');
    else if (out && !clipped(el)) found.push(name(el) + ' sticks out');
  }
  return found;
})()`;

const SIDEWAYS = sideways();
const PANEL = sideways('#field-binding');
// Live page is in More, which opens inside the window.
const LIVE = `(async () => {
  document.querySelector('#more button').click();
  await new Promise((done) => setTimeout(done, 300));
  const link = document.querySelector('.top a[href="/live"]'), { left, right } = link.getBoundingClientRect();
  const seen = [link.getClientRects().length, left >= 0 && right <= innerWidth];
  document.querySelector('#more button').click();
  await new Promise((done) => setTimeout(done, 300));
  return seen;
})()`;

for (const [width, font, scheme] of /** @type {const} */ ([[320, 16, 'light'], [320, 16, 'dark'],
  [320, 32, 'light'], [320, 32, 'dark'], [390, 32, 'light'], [390, 32, 'dark']])) {
  const large = font > 16;
  test(large ? `at ${width} px and 200 % text (${scheme}) the binding panel and Live page fit the window`
    : `at ${width} px (${scheme}) nothing scrolls sideways and the canvas fits the window`, {
    timeout: 90000, skip: !findChrome(),
  }, async (t) => {
    const port = await freePort();
    assert.equal(await chromeUp(port), false);
    const server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try {
        if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
      } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    const evidence = process.env.AGILITY_EVIDENCE_DIR;
    const shot = async (name) => {
      if (!evidence) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(evidence, `${name}-${width}-${font}-${scheme}.png`), Buffer.from(data, 'base64'));
    };
    const frame = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    await send('Emulation.setDeviceMetricsOverride', { width, height: 640, deviceScaleFactor: 1, mobile: false });
    await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete' && document.fonts.status === 'loaded'
      && document.querySelector('bp-agility')?.readOnly === false
      && !!document.querySelector('[data-slot=agility-viewport-status]') && !!document.querySelector(${
  JSON.stringify(BLOCK)})`), 'the editor');
    await frame();

    const start = await evaluate(`[document.querySelector('[data-slot=agility-viewport-status]').textContent,
      document.querySelector('bp-agility [data-slot=agility-canvas]').getBoundingClientRect().right,
      document.documentElement.clientWidth,
      document.querySelector('[data-slot=agility-viewport-status]').getBoundingClientRect().height]`);
    assert.deepEqual(await evaluate(LIVE), [1, true], 'Live page is one box, cut off nowhere');
    assert.deepEqual(await evaluate(PANEL), [], 'the panel fits while it says to select a block');
    if (!large) {
      assert.deepEqual(await evaluate(SIDEWAYS), [], 'nothing scrolls sideways at the start');
      assert.ok(start[1] <= start[2] + 0.5, `the canvas ends at ${start[1]} in a ${start[2]} px window`);
      assert.equal(start[0], '375 px · Compact, fit to the window');
      assert.ok(start[3] <= 37, `the width line is one line, not ${start[3]} px tall`);
    }
    await shot('start');

    // A selected block brings the inspector sheet; still nothing sideways, and the block's words end in the window.
    await evaluate(`document.querySelector(${JSON.stringify(BLOCK)}).scrollIntoView({ block: 'center' })`);
    await click(BLOCK);
    const picked = `document.querySelector(${JSON.stringify(BLOCK)}).getAttribute('aria-selected') === 'true'`;
    await until(() => evaluate(picked), 'the block to be selected');
    await frame();
    // Its field-binding panel fits too: words and buttons wrap, fields narrow ("Add field and fill this block").
    assert.deepEqual(await evaluate(large ? PANEL : SIDEWAYS), [], 'nothing scrolls sideways with a block selected');
    const block = await evaluate(`document.querySelector(${JSON.stringify(BLOCK)}).getBoundingClientRect().right`);
    assert.ok(block <= start[2] + 0.5, `the selected block ends at ${block} in a ${start[2]} px window`);
    await shot('selected');
    if (large) {
      const { press } = keyboard(send);
      const inSheet = `!!document.activeElement?.closest('aside.inspector')`;
      const name = `document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim()`;
      for (const shift of [0, 8]) {
        const stops = [];
        for (let i = 0; i < 20 && !(stops.length && !(await evaluate(inSheet))); i++) {
          await press('Tab', shift);
          await frame();
          if (await evaluate(inSheet)) stops.push([await evaluate(name), ...await evaluate(SEEN)]);
        }
        await shot(shift ? 'sheet-shift-tab' : 'sheet-tab');
        assert.ok(stops.length >= 5, `the sheet's stops: ${JSON.stringify(stops)}`);
        assert.deepEqual(stops.filter(([, ...seen]) => seen.join() !== 'true,true,true'), [],
          `${shift ? 'Shift+Tab' : 'Tab'}: [name, ring, whole, on top] of each stop under the row or cut`);
      }
    }
    await evaluate(`document.getElementById('field-binding').scrollIntoView({ block: 'start' })`);
    await frame();
    await shot('binding');
    if (large) {
      // A name that breaks the rule: its error wraps inside the panel too.
      await evaluate(`(() => { const input = document.querySelector('#field-binding input[aria-label="Field name"]');
        input.value = '1st'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await until(() => evaluate(`document.querySelector('#field-binding ui-field[invalid] ui-field-error')
        ?.checkVisibility() === true`), 'the field name error');
      assert.deepEqual(await evaluate(PANEL), [], 'the panel fits with the field name error shown');
      await shot('binding-error');
    }
  });
}
