// Polish window 81, by a real mouse drag. The heading sits alone in row 1, columns 1–2, with the
// paragraph below it in columns 3–4 (test-support/beside-page.mjs). On main, Alt+Down and a drag one row down on the
// heading closed the row it left, so the heading stayed in row 1 and the paragraph, image and action moved up a row,
// and Alt+Down said "Row 1, column 1. The empty row above it closes.". Now only the heading moves, and the words say
// the row it is in. Phone at 200 % text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BESIDE, createBesidePage } from '../test-support/beside-page.mjs';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

const CANVAS = 'bp-agility [data-slot=agility-canvas]';
const MOVED = { ...BESIDE, h1: [2, 1, 3, 3] };
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// Each block's drawn [row, column, row end, column end], from its grid area.
const DRAWN = `Object.fromEntries([...document.querySelectorAll('${CANVAS} > [data-slot=agility-block]')].map((n) => [
  n.dataset.blockId ?? n.querySelector('[data-block]')?.dataset.block,
  getComputedStyle(n).gridArea.split(' / ').map(Number)]))`;

test('a block with another below it in other columns moves down by a drag, and nothing else moves', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, send, open, saved, draft, shot, sideways, wait, server } = tab;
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
  for (const at of LOOKS.slice(0, 1)) {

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
