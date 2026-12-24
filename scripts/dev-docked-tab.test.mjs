// Tab from an open Email preview to the canvas while a block is selected, in headless Chrome at 200 % text (the
// browser's font size at 32 px), 768 and 1440 wide, light and dark. The preview docked over the canvas (#509) puts the
// editor's bar under the inspector sheet the selection pins; each stop is still ringed, whole and on top, the sheet
// over none of them. With AGILITY_EVIDENCE_DIR set it saves docked-tab-<width>-<scheme>.png at the editor's bar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { reach } from '../test-support/chrome-env.mjs';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { mailPixels } from './lib/m3-mail-pixels.mjs';
import { EDITOR, PAINT, keyboard, waiter } from './lib/keyboard-journey.mjs';

const BLOCK = '[data-slot=agility-canvas] [data-slot=agility-block]';
// The focused control: its name, and whether it is ringed, whole in the window and on top at its centre.
const STOP = `(() => {
  const el = document.activeElement, box = el.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height / 2, 12));
  return { name: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30),
    seen: [el.matches(':focus-visible'), box.top >= 0 && box.bottom <= innerHeight,
      !!hit && (el === hit || el.contains(hit) || hit.contains(el))] };
})()`;

test('Tab from a docked Email preview to the canvas, with a block selected at 200 % text, stops on nothing hidden', {
  skip: !findChrome(), timeout: 240000,
}, async (t) => {
  const tab = await journeyTab(t);
  const { evaluate, send, server } = tab;
  const wait = waiter(evaluate);
  const { press } = keyboard(send);
  /** A press and release at the element's middle, as a mouse does. @param {string} element */
  const click = async (element) => {
    const [x, y] = await evaluate(`(() => { const el = ${element}; el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(r.height / 2, 10)]; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  };
  for (const width of [768, 1440]) {
    for (const scheme of ['light', 'dark']) {
      await t.test(`${width} ${scheme}`, async () => {
        await send('Page.navigate', { url: 'about:blank' });
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
        const body = JSON.stringify({ section: createM1Page(), fields: [] });
        assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
        assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false && !!document.querySelector(
          '${BLOCK}')`);
        await evaluate('document.fonts.ready.then(() => true)');
        // A block selected by a click pins the sheet; Email opens its preview over the canvas, focus on the preview.
        await click(`document.querySelectorAll('${BLOCK}')[1]`);
        await wait(`getComputedStyle(document.querySelector('.inspector')).position === 'sticky'`);
        await evaluate('scrollTo(0, 0)');
        const email = '[data-slot=agility-surface-bar] [value=email]';
        await reach(evaluate, email); // in More, where text is this large
        await click(`document.querySelector('${email}')`);
        await wait(`document.activeElement?.closest('#mail-preview') !== null`);
        // Tab once the preview is whole: the comparison that lists its differences from Web runs when the browser is
        // idle. Tabbing before it ends, on a slow runner, focused Desktop, and the list then arrived above it and
        // pushed it 352 px down, out of the preview's box and under the sheet.
        await wait(`!document.querySelector('[data-slot=agility-surface-parity]').hasAttribute('aria-busy')
          && document.querySelectorAll('#mail-preview [data-slot=agility-surface-differences] li').length > 0`);
        const stops = [];
        for (let i = 0; i < 16 && !(await evaluate(`document.activeElement.matches('${BLOCK}')`)); i++) {
          await press('Tab');
          await evaluate(PAINT);
          await evaluate(PAINT);
          // The message-top link is a Tab stop inside the sandbox. Measure that link and its focus ring,
          // not the entire scrolling email, which can be taller than the viewport.
          if (await evaluate("document.activeElement.matches('#mail-preview iframe')")) {
            const { focus, text } = await mailPixels(tab, 0, 'Return to the top');
            assert.ok(focus >= 3 && text >= 7, 'the focused link is visible in the dock');
            continue;
          }
          const stop = await evaluate(STOP);
          stops.push(stop);
          if (stop.name === 'View') await saveEvidence(tab, `docked-tab-${width}-${scheme}`);
        }
        assert.ok(stops.some((stop) => stop.name === 'View'), 'Tab reaches View in the editor\'s bar');
        assert.deepEqual(stops.filter((stop) => stop.seen.join() !== 'true,true,true'), [], 'every stop is seen');
      });
    }
  }
});
