// While a paragraph's words are open on the canvas, the key note that says how the edit ends (#505, drawn in #486's
// note) covers none of the canvas's words, as well as no control and not the box. At 390 and 320 px the canvas fills
// the window, so the note's first spot, above the inspector sheet, can fall on the next block's words (the image's
// caption); it then takes a spot clear of them. Light and dark, 100 % and 200 % text (Chrome's font size at 32 px).
// Set AGILITY_EVIDENCE_DIR to save each look as edit-note-<width>-<font>-<scheme>.png.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, SEEN, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const TEXT = '[data-slot=agility-text]';
// What the shown note meets: [canvas words, controls outside the canvas, the focused box], each as a list, and
// whether the note could fit above or below the box at all: above a host's fixed or sticky sheet, 16 px clear.
const UNDER = `(() => {
  const note = document.querySelector('[data-slot=agility-key-note]'), n = note.getBoundingClientRect();
  const canvas = document.querySelector('bp-agility [data-slot=agility-canvas]'), focus = document.activeElement;
  const meets = (b) => n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom;
  const words = [], walk = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const box = t.parentElement.getBoundingClientRect();
    if (!t.nodeValue.trim() || focus.contains(t) || box.width <= 1 || box.height <= 1) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    if ([...range.getClientRects()].some(meets)) words.push(t.nodeValue.trim());
  }
  const named = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
  const controls = [...document.querySelectorAll(named)]
    .filter((c) => c !== focus && !canvas.contains(c) && !c.contains(canvas) && meets(c.getBoundingClientRect()))
    .map((c) => (c.textContent || c.getAttribute('aria-label') || c.localName).trim());
  let floor = innerHeight;
  for (const hit of document.elementsFromPoint(innerWidth / 2, innerHeight - 2)) {
    for (let el = hit; el && !el.contains(note); el = el.parentElement) {
      const { position } = getComputedStyle(el);
      if (position === 'fixed' || position === 'sticky') floor = Math.min(floor, el.getBoundingClientRect().top);
    }
  }
  const f = focus.getBoundingClientRect(), room = Math.max(f.top - 32, floor - 32 - f.bottom);
  return [words, controls, meets(f) ? [focus.localName] : [], n.height <= room - 1];
})()`;

test('the edit note covers none of the canvas\'s words, no control and not the box, at 390 and 320', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  const tab = await journeyTab(t);
  const { evaluate, send, server } = tab;
  const wait = waiter(evaluate);
  const { press } = keyboard(send);
  const mouse = async (/** @type {number[]} */ [x, y]) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
    }
  };

  for (const width of [390, 320]) {
    for (const font of [16, 32]) {
      for (const scheme of ['light', 'dark']) {
        await t.test(`${width} px, ${font} px text, ${scheme}`, async () => {
          await send('Page.navigate', { url: 'about:blank' });
          const metrics = { width, height: 844, deviceScaleFactor: 1, mobile: false };
          await send('Emulation.setDeviceMetricsOverride', metrics);
          await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
          await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
          const body = JSON.stringify({ section: createM1Page(), fields: [] });
          assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
          assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
          await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
          await evaluate('document.fonts.ready.then(() => true)');

          // A double-click on the paragraph's words opens its box, and the note says how the edit ends.
          await mouse(await evaluate(`(() => {
            const id = ${EDITOR}.section.blocks.find((b) => b.type === 'paragraph').id;
            const el = document.querySelector('bp-agility [data-block-id="' + id + '"] > *');
            el.scrollIntoView({ block: 'center' });
            const r = el.getBoundingClientRect();
            return [r.left + Math.min(r.width / 2, 24), r.top + Math.min(r.height / 2, 10)];
          })()`));
          await wait(is(TEXT));
          await wait(`!!document.querySelector('[data-slot=agility-key-note]')?.textContent.includes('Enter saves')`);
          await evaluate(PAINT);
          assert.deepEqual(await evaluate(SEEN), [true, true, true], 'the box shows, whole and on top');
          const [words, controls, box, fits] = await evaluate(UNDER);
          assert.deepEqual([words, controls], [[], []], 'the note covers no words and no control');
          // With 200 % text on a phone the box and the note may not both fit above the sheet (at 320, and at 390 in
          // CI's fonts): the note then leaves the box's first line in view (SEEN), as #486 does. Window 28 lists it.
          if (fits) assert.deepEqual(box, [], 'the note does not cover the box');
          else assert.equal(font, 32, 'only 200 % text leaves no room beside the box');
          await saveEvidence(tab, `edit-note-${width}-${font}-${scheme}`);
          await press('Escape');
          await wait(`!document.activeElement?.matches('${TEXT}')`);
        });
      }
    }
  }
});
