// Polish window 78, by real key presses and a real mouse drag. On main, Alt+Down, Space Down Down Space, Layout →
// Row 2 and a drag one row down on the top heading all left it in row 1: the row it left closed, so the paragraph
// slid up under it, and that overlap was saved, unsaid by the drop and by Layout. Now the row stays while the heading
// sits on the paragraph, so the heading moves as asked and every way of moving it says the overlap. Alt+Down on the
// bottom block, whose row closes back under it, said "Row N … The empty row above it closes."; it now says it is
// already at the bottom. Phone at 200 % text and desktop, light and dark.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { findChrome } from './lib/chrome.mjs';

const CANVAS = 'bp-agility [data-slot=agility-canvas]';
const NOTE = 'bp-agility [data-slot=agility-key-note]';
const OPEN = '.inspector [data-slot=agility-place-disclosure]';
const TOGGLE = '.inspector [data-slot=agility-place-toggle] [data-slot=button]';
const ROW = `${OPEN} input[name=row]`;
const SAID = `${OPEN} [data-slot=agility-place-said]`;
const ALT = 1;
const P = 'Paragraph “Start with a shape. See how it fits on a wide…”';
const OVER = `Overlaps ${P}: one hides part of the other.`;
// The drop and Layout name the block they cover by its type.
const BRIEF = 'Overlaps Paragraph: one hides part of the other.';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// Each block's drawn [row, column, row end, column end], from its grid area.
const DRAWN = `Object.fromEntries([...document.querySelectorAll('${CANVAS} > [data-slot=agility-block]')].map((n) => [
  n.dataset.blockId ?? n.querySelector('[data-block]')?.dataset.block,
  getComputedStyle(n).gridArea.split(' / ').map(Number)]))`;
// The words, whole in the window and not painted over, and the focused block with its keyboard ring, drawn on top (a
// moved block over another stays in sight) and not under the words. Presses pass through the key note, so it takes
// part in the hit test only while this looks.
const SEEN = (/** @type {string} */ sel) => `(() => {
  const el = ${q(sel)}, r = el.getBoundingClientRect(), f = document.activeElement, was = el.style.pointerEvents;
  el.style.pointerEvents = 'auto';
  const b = f.getBoundingClientRect(), top = document.elementFromPoint(b.left + 12, b.top + 12);
  const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
  el.style.pointerEvents = was;
  return { words: el.textContent, whole: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth
    && !!hit && (el.contains(hit) || hit.contains(el)), focus: f?.dataset.blockId ?? f?.name ?? '',
    ring: !!f?.matches(':focus-visible') && !!top && f.contains(top) };
})()`;

test('the top heading moves down by keys, Layout and a drag, says what it covers, and the bottom block says why not', {
  skip: !findChrome(), timeout: 480000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, send, key, open, saved, draft, shot, sideways, wait } = tab;
  const { press } = keyboard(tab);
  const start = createM1Page().layout.frames;
  const places = async (/** @type {string} */ frame) => Object.fromEntries(Object.entries(
    (await draft()).section.layout.frames[frame].places).map(([id, p]) => [id, /** @type {any} */ (p).area]));
  const select = (/** @type {string} */ id) => evaluate(`(${EDITOR}.select(['${id}']), ${EDITOR}.focusBlock('${id}'))`);
  /** The saved draft, the screen and the words agree: the heading starts in `row`, the paragraph has not moved. */
  const landed = async (/** @type {string} */ frame, /** @type {number} */ row) => {
    const after = await places(frame);
    assert.equal(after.h1[0], row, 'the heading is in the row it was moved to');
    assert.deepEqual(after.p1, start[frame].places.p1.area, 'the paragraph stays where it was');
    assert.deepEqual(await evaluate(DRAWN), after, 'the screen agrees with the saved draft');
    return after;
  };
  for (const at of LOOKS) {
    const frame = at[1];
    await t.test(`${lookName(at)}: Alt+Down twice on the top heading`, async () => {
      await open(at);
      await select('h1');
      /** @type {string[]} */ const said = [];
      for (let i = 0; i < 2; i++) {
        const was = await evaluate(`${EDITOR}.rev`);
        await key('ArrowDown', 'ArrowDown', ALT);
        said.push(await evaluate(`${q(NOTE)}.textContent`));
        await saved(was);
      }
      const after = await landed(frame, 3);
      assert.deepEqual(said, [`Row 2, column ${after.h1[1]}. ${OVER}`, `Row 3, column ${after.h1[1]}.`]);
      assert.deepEqual(await evaluate(SEEN(NOTE)), { words: said[1], whole: true, focus: 'h1', ring: true });
      assert.equal(await sideways(), true, 'no sideways page');
      await shot('alt-down-twice');
    });

    await t.test(`${lookName(at)}: Space, Down, Down, Space on the top heading`, async () => {
      await open(at);
      await select('h1');
      const was = await evaluate(`${EDITOR}.rev`);
      for (const k of [' ', 'ArrowDown', 'ArrowDown', ' ']) await key(k, k === ' ' ? 'Space' : k);
      await saved(was);
      const after = await landed(frame, 3);
      const { words, ...seen } = await evaluate(SEEN(NOTE));
      assert.match(words, /^Dropped Heading “.+”\. Row 3, column \d+\. /);
      assert.ok(words.endsWith(`Row 3, column ${after.h1[1]}. ${BRIEF}`), words);
      assert.deepEqual(seen, { whole: true, focus: 'h1', ring: true });
      await shot('space-drop');
    });

    await t.test(`${lookName(at)}: Layout, Row 2 on the top heading`, async () => {
      await open(at);
      await select('h1');
      await evaluate(OPEN_DETAILS); // on a phone Layout is in the form
      await evaluate(`(${q(TOGGLE)}.focus(), true)`);
      await press('Enter');
      await wait(`!${q(OPEN)}.hidden`);
      await evaluate(`(${q(ROW)}.focus(), ${q(ROW)}.select(), true)`);
      await press('2');
      await wait(`${q(ROW)}.value === '2'`);
      const was = await evaluate(`${EDITOR}.rev`);
      await press('Enter');
      await saved(was);
      await landed(frame, 2);
      await wait(`${q(SAID)}.textContent !== ''`, 3000);
      await wait(`${SEEN(SAID)}.whole`, 3000).catch(() => {});
      await shot('layout-row-2');
      assert.equal(await evaluate(`${q(ROW)}.value`), '2', 'Row shows where the heading is');
      assert.deepEqual(await evaluate(SEEN(SAID)), { words: BRIEF,
        whole: true, focus: 'row', ring: true });
    });

    await t.test(`${lookName(at)}: a mouse drag one row down on the top heading`, async () => {
      await open(at);
      await select('h1');
      const { x, y, pitch } = await evaluate(`(async () => {
        const { measureGrid } = await import('/src/canvas/pointer.js');
        const node = ${q(`${CANVAS} [data-block-id=h1]`)};
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        const box = node.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2,
          pitch: measureGrid(${q(CANVAS)}).grid.pitch };
      })()`);
      const mouse = (/** @type {string} */ type, /** @type {number} */ to, /** @type {number} */ buttons) =>
        send('Input.dispatchMouseEvent', { type, x, y: to, buttons, button: 'left', clickCount: 1 });
      const was = await evaluate(`${EDITOR}.rev`);
      await mouse('mousePressed', y, 1);
      await mouse('mouseMoved', y + pitch / 2, 1);
      await mouse('mouseMoved', y + pitch, 1);
      await mouse('mouseReleased', y + pitch, 0);
      await saved(was);
      await landed(frame, 2);
      await shot('drag-one-row');
    });

    await t.test(`${lookName(at)}: Alt+Down twice on the bottom block`, async () => {
      await open(at);
      await select('a1');
      const words = 'Action “Return to the top” is already at the bottom.';
      for (let i = 0; i < 2; i++) {
        await key('ArrowDown', 'ArrowDown', ALT);
        await wait(`${q(NOTE)}.textContent === ${JSON.stringify(words)}`, 3000);
        await new Promise((done) => setTimeout(done, 800)); // longer than a key run, so a move would have saved
      }
      assert.deepEqual(await places(frame), Object.fromEntries(Object.entries(start[frame].places)
        .map(([id, p]) => [id, p.area])), 'nothing moved');
      assert.deepEqual(await evaluate(SEEN(NOTE)), { words, whole: true, focus: 'a1', ring: true });
      await shot('bottom-alt-down');
    });
  }
});
