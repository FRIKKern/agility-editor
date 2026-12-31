// Polish window 81, by a real key press and a real mouse drag. The heading sits alone in row 1, columns 1–2, with the
// paragraph below it in columns 3–4 (test-support/beside-page.mjs). On main, Alt+Down and a drag one row down on the
// heading closed the row it left, so the heading stayed in row 1 and the paragraph, image and action moved up a row,
// and Alt+Down said "Row 1, column 1. The empty row above it closes.". Now only the heading moves, and the words say
// the row it is in. Phone at 200 % text and desktop, light and dark.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BESIDE, createBesidePage } from '../test-support/beside-page.mjs';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

const CANVAS = 'bp-agility [data-slot=agility-canvas]';
import { NOTE } from '../test-support/page-row.mjs';
const ALT = 1;
const MOVED = { ...BESIDE, h1: [2, 1, 3, 3] };
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// Each block's drawn [row, column, row end, column end], from its grid area.
const DRAWN = `Object.fromEntries([...document.querySelectorAll('${CANVAS} > [data-slot=agility-block]')].map((n) => [
  n.dataset.blockId ?? n.querySelector('[data-block]')?.dataset.block,
  getComputedStyle(n).gridArea.split(' / ').map(Number)]))`;
// The note, whole in the window and not painted over, and the focused block with its keyboard ring, not under the
// note. Presses pass through the key note, so it takes part in the hit test only while this looks.
const SEEN = `(() => {
  const el = ${q(NOTE)}, r = el.getBoundingClientRect(), f = document.activeElement, was = el.style.pointerEvents;
  el.style.pointerEvents = 'auto';
  const b = f.getBoundingClientRect(), top = document.elementFromPoint(b.left + 12, b.top + 12);
  const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
  el.style.pointerEvents = was;
  return { words: el.textContent, whole: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth
    && !!hit && (el.contains(hit) || hit.contains(el)), focus: f?.dataset.blockId ?? '',
    ring: !!f?.matches(':focus-visible') && !!top && f.contains(top) };
})()`;

test('a block with another below it in other columns moves down by a key or a drag, and nothing else moves', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, send, key, open, saved, draft, shot, sideways, wait, server } = tab;
  /** Opens `at` on the beside page with the heading selected and focused. */
  const beside = async (/** @type {(typeof LOOKS)[number]} */ at) => {
    await open(at);
    const body = JSON.stringify({ section: createBesidePage(), fields: [] });
    assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
    await send('Page.navigate', { url: 'about:blank' });
    await wait(`location.href === 'about:blank' && document.readyState === 'complete'`);
    assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false && ${EDITOR}.frame === '${at[1]}'`);
    await evaluate('document.fonts.ready.then(() => true)');
    assert.deepEqual(await places(at[1]), BESIDE, 'the beside page is loaded');
    await evaluate(`(${EDITOR}.select(['h1']), ${EDITOR}.focusBlock('h1'))`);
  };
  const places = async (/** @type {string} */ frame) => Object.fromEntries(Object.entries(
    (await draft()).section.layout.frames[frame].places).map(([id, p]) => [id, /** @type {any} */ (p).area]));
  /** The saved draft and the screen agree: the heading is in row 2 and no other block moved. */
  const landed = async (/** @type {string} */ frame) => {
    assert.deepEqual(await places(frame), MOVED, 'only the heading moved');
    assert.deepEqual(await evaluate(DRAWN), MOVED, 'the screen agrees with the saved draft');
  };
  for (const at of LOOKS) {
    await t.test(`${lookName(at)}: Alt+Down on the heading`, async () => {
      await beside(at);
      const was = await evaluate(`${EDITOR}.rev`);
      await key('ArrowDown', 'ArrowDown', ALT);
      const words = await evaluate(`${q(NOTE)}.textContent`);
      await saved(was);
      await landed(at[1]);
      assert.equal(words, 'Row 2, column 1.');
      assert.deepEqual(await evaluate(SEEN), { words, whole: true, focus: 'h1', ring: true });
      assert.equal(await sideways(), true, 'no sideways page');
      await shot('beside-alt-down');
    });
  }
  for (const at of [LOOKS[0], LOOKS[2]]) {

    await t.test(`${lookName(at)}: a mouse drag one row down on the heading`, async () => {
      await beside(at);
      const { x, y, pitch, move, resize } = await evaluate(`(async () => {
        const { measureGrid } = await import('/src/canvas/pointer.js');
        const node = ${q(`${CANVAS} [data-block-id=h1]`)};
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        const box = node.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        const edge = node.querySelector('[data-resize=e]'), r = edge.firstElementChild.getBoundingClientRect();
        const resize = r.width >= 24 && r.height >= 24 && [r.left + 1, r.right - 1].every(px =>
          [r.top + 1, r.bottom - 1].every(py => edge.contains(document.elementFromPoint(px, py))));
        return { x, y, resize, move: node.contains(hit) && !hit.closest('[data-resize]'),
          // One row down is the heading's own: at 200 % text it is taller than an empty one.
          pitch: box.height + measureGrid(${q(CANVAS)}).grid.rg };
      })()`);
      assert.equal(move, true, 'the centre grabs the heading and leaves the resize handle at its edge');
      assert.equal(resize, true, 'the 24px width target stays reachable');
      const mouse = (/** @type {string} */ type, /** @type {number} */ to, /** @type {number} */ buttons) =>
        send('Input.dispatchMouseEvent', { type, x, y: to, buttons, button: 'left', clickCount: 1 });
      const was = await evaluate(`${EDITOR}.rev`);
      // Held so high that it is let go inside the window: outside it goes home.
      const from = Math.min(y, await evaluate('innerHeight') - pitch - 70);
      await mouse('mousePressed', from, 1);
      await mouse('mouseMoved', from + pitch / 2, 1);
      await mouse('mouseMoved', from + pitch, 1);
      await mouse('mouseReleased', from + pitch, 0);
      await saved(was);
      await landed(at[1]);
      assert.equal(await sideways(), true, 'no sideways page');
      await shot('beside-drag');
    });
  }
});
