// Tab from an open Email preview to the canvas while a block is selected, in headless Chrome at 200 % text (the
// browser's font size at 32 px), 768 and 1440 wide, light and dark. The preview docked over the canvas (#509) puts the
// editor's bar under the inspector sheet the selection pins; each stop is still ringed, whole and on top, the sheet
// over none of them. With AGILITY_EVIDENCE_DIR set it saves docked-tab-<width>-<scheme>.png at the editor's bar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { reach } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { inMailFrame } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';
import { mailPixels } from './lib/m3-mail-pixels.mjs';
import { EDITOR, PAINT, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const BLOCK = '[data-slot=agility-canvas] [data-slot=agility-block]';
const REGION = '#mail-preview [data-slot=agility-mail-content]';
// The focused control: its tag, and whether it is ringed, whole in the window and on top at its centre.
const STOP = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body || el.localName === 'iframe') return { tag: el?.localName ?? 'none' };
  const box = el.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height / 2, 12));
  return { tag: el.localName, view: (el.getAttribute('aria-label') || el.textContent).trim() === 'View',
    seen: [el.matches(':focus-visible'), box.top >= 0 && box.bottom <= innerHeight,
      !!hit && (el === hit || el.contains(hit) || hit.contains(el))] };
})()`;

// Key-up can leave focus on the editor's body, and even an active iframe can precede focus on its link.
// Measure the message-top link and its ring, not the entire scrolling email, which can exceed the viewport.
async function checkLink(tab, step) {
  const focused = 'document.hasFocus() && document.activeElement === document.links[0]';
  try {
    await until(async () => await tab.evaluate(is(`${REGION} iframe`)) && await inMailFrame(tab.port, focused),
      'focus on the email link');
    const { focus, text } = await mailPixels(tab, 0, 'Return to the top');
    assert.ok(focus >= 3 && text >= 7, 'the focused link is visible in the dock');
  } catch (cause) {
    const tag = 'document.activeElement?.localName';
    const page = await tab.evaluate(tag), mail = await inMailFrame(tab.port, tag).catch(() => 'unavailable');
    throw new Error(`Tab ${step}, editor <${page}>, email <${mail}>: ${cause.message}`, { cause });
  }
}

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
        for (let step = 1; step <= 16 && !(await evaluate(is(BLOCK))); step++) {
          const fromRegion = await evaluate(is(REGION));
          await press('Tab');
          if (fromRegion) {
            await checkLink(tab, step);
            stops.push({ tag: 'a', link: true });
            continue;
          }
          await evaluate(PAINT);
          await evaluate(PAINT);
          const stop = await evaluate(STOP);
          const at = `Tab ${step}, focus on <${stop.tag}>`;
          assert.ok(stop.seen, `${at} instead of an editor control`);
          assert.deepEqual(stop.seen, [true, true, true], `${at} must be ringed, whole and on top`);
          stops.push(stop);
          if (stop.view) await saveEvidence(tab, `docked-tab-${width}-${scheme}`);
        }
        const path = stops.map((stop, i) => `Tab ${i + 1} <${stop.tag}>`).join(', ');
        assert.ok(stops.some((stop) => stop.link), `Missed the email link and its ring after ${path}`);
        assert.ok(stops.some((stop) => stop.view), `Missed View in the editor's bar after ${path}`);
      });
    }
  }
});
