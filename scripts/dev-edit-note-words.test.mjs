// While a paragraph's words are open on the canvas, the key note that says how the edit ends (#505, drawn in #486's
// note) covers none of the canvas's words, as well as no control and not the box. At 390 and 320 px the canvas fills
// the window, so the note's first spot, above the inspector sheet, can fall on the next block's words (the image's
// caption); it then takes a spot clear of them. At 200 % text the box and the note may not both fit above the sheet:
// the note then lies over the sheet, never over the box. 100 % and 200 % text (font size 32 px).
// Set AGILITY_EVIDENCE_DIR to save each look as edit-note-<width>-<font>-<scheme>.png.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, MOD, PAINT, SEEN, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const TEXT = '[data-slot=agility-text]';
// What the shown note meets: [canvas words, controls outside the canvas, the focused box], each as a list, and
// whether it is drawn on top. Over the sheet it may hide the sheet's controls: they are past the focus, and leaving
// the box empties the note.
const UNDER = `(() => {
  const note = document.querySelector('[data-slot=agility-key-note]'), n = note.getBoundingClientRect();
  const canvas = document.querySelector('bp-agility [data-slot=agility-canvas]'), focus = document.activeElement;
  const meets = (b) => n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom;
  let floor = innerHeight;
  for (const hit of document.elementsFromPoint(innerWidth / 2, innerHeight - 2)) {
    for (let el = hit; el && !el.contains(note); el = el.parentElement) {
      const { position } = getComputedStyle(el);
      if (position === 'fixed' || position === 'sticky') floor = Math.min(floor, el.getBoundingClientRect().top);
    }
  }
  const words = [], walk = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const box = t.parentElement.getBoundingClientRect();
    if (!t.nodeValue.trim() || focus.contains(t) || box.width <= 1 || box.height <= 1) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    // Words behind the sheet are not shown, so they are not the note's to hide.
    if ([...range.getClientRects()].some((r) => r.top < floor && meets(r))) words.push(t.nodeValue.trim());
  }
  // Lying over the sheet, below the box, the note may hide the sheet's own controls.
  const f = focus.getBoundingClientRect(), over = n.top >= f.bottom && n.bottom > floor;
  const named = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
  const controls = [...document.querySelectorAll(named)]
    .filter((c) => c !== focus && !canvas.contains(c) && !c.contains(canvas) && meets(c.getBoundingClientRect()))
    .filter((c) => !(over && c.getBoundingClientRect().bottom > floor))
    .map((c) => (c.textContent || c.getAttribute('aria-label') || c.localName).trim());
  // And the note is drawn on top, over the sheet too (it lets presses through, so it takes them only to be found).
  note.style.pointerEvents = 'auto';
  const shown = note.contains(document.elementFromPoint((n.left + n.right) / 2, (n.top + n.bottom) / 2));
  note.style.pointerEvents = 'none';
  return [words, controls, meets(f) ? [focus.localName] : [], shown];
})()`;

// The page is scrolled, and the note stands in the row at the top, or right under it. And where
// that is, for a picture of it.
const COVERED = `(() => {
  const note = document.querySelector('[data-slot=agility-key-note]').getBoundingClientRect();
  const { x, y, width, bottom } = document.querySelector('.top').getBoundingClientRect();
  const height = Math.max(bottom, document.querySelector('[data-hang]')?.getBoundingClientRect().bottom ?? 0) - y;
  return { is: [scrollY > 0, note.top >= y && note.bottom <= y + height], clip: { x, y: y + scrollY, width, height } };
})()`;

test('the edit note covers none of the canvas\'s words, no control and not the box, at 390 and 320', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  // By touch the note shows no advice about keys.
  const tab = await journeyTab(t, { mouse: true });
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
      for (const scheme of width === 320 && font === 32 ? ['light', 'dark'] : ['light']) {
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
          // Shown the first time a text is opened on a machine, which each of these is (src/element/edit-hint.js).
          await evaluate("localStorage.removeItem('agility.writing-help')");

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
          const under = await evaluate(UNDER);
          // At 200 % text the heading over it has gone up under the row, as it does when a page scrolls.
          const gone = font === 32 ? under[0].filter((/** @type {string} */ word) => word === 'Welcome') : [];
          if (gone.length) {
            // The row is what covers it, and lets nothing through: it is drawn the same with the heading and without.
            // The line under it fades in as the note comes (src/chrome/writing-page.css): after that nothing changes.
            await evaluate(`Promise.all(document.querySelector('.top')
              .getAnimations({ subtree: true }).map((one) => one.finished.catch(() => {}))).then(() => true)`);
            const { is, clip } = await evaluate(COVERED), pictures = [];
            for (const seen of ['', 'hidden', '']) {
              await evaluate(`document.querySelector('[data-slot=agility-canvas] h1').style.visibility = '${seen}'`);
              await evaluate(PAINT);
              pictures.push((await send('Page.captureScreenshot', { clip: { ...clip, scale: 1 } })).data);
            }
            assert.deepEqual([...is, ...pictures.map((one) => one === pictures[0])], [true, true, true, true, true]);
          }
          assert.deepEqual(under, [gone, [], [], true], 'the note shows, over no words, no control and not the box');
          await saveEvidence(tab, `edit-note-${width}-${font}-${scheme}`);
          // Emptied, then refused for it (marked invalid), the box keeps the focus and stays clear of the note.
          await press('a', MOD);
          await press('Delete');
          await wait(`document.activeElement?.matches('${TEXT}') && document.activeElement.value === ''`);
          for (const state of ['empty', 'refused']) {
            if (state === 'refused') await press('Enter', MOD);
            if (state === 'refused') await wait(`document.activeElement.getAttribute('aria-invalid') === 'true'`);
            await evaluate(PAINT);
            assert.deepEqual([await evaluate(SEEN), await evaluate(UNDER)], [[true, true, true], under], state);
          }
          await press('Escape');
          await wait(`!document.activeElement?.matches('${TEXT}')`);
        });
      }
    }
  }
});
