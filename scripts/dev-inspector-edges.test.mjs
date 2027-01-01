// Polish window 83. In the bottom sheet at 1440 px, Heading, Level and Link target lost their top and bottom edge
// once the page scrolled after the sheet first showed them: Chrome left those edges unpainted, and at 390 px with
// 200 % text some sides faded under 3:1. Each box now keeps all four edges at 3:1 or more against the ground, read
// from the screen's pixels after a scroll: at rest, empty (Link target), wrong (an emptied Heading) and with focus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepFormOpen } from '../test-support/details.mjs';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { contrast } from '../test-support/look-tab.mjs';
import { pngPixels } from '../test-support/png-pixels.mjs';
import { findChrome } from './lib/chrome.mjs';

const NAMES = ['heading', 'level', 'anchor'];
const BOX = (/** @type {string} */ name) => `document.querySelector('[data-block-type=heading] input[name=${name}]')`;
const RECT = (/** @type {string} */ name) => `(() => { const q = ${BOX(name)}.getBoundingClientRect();
  return [q.left, q.top, q.right, q.bottom]; })()`;

/** Each side's weakest point: the edge's pixel, or the one `inset` px inside it, against the ground 3 px outside the
 * box, at five points along the side. @param {[number, number, number][][]} rows @param {number[]} rect */
function edges(rows, [left, top, right, bottom], inset = 0) {
  /** @param {number} x @param {number} y */
  const at = (x, y) => `rgb(${rows[Math.round(y)][Math.round(x)]})`;
  /** @param {number} a @param {number} z */
  const along = (a, z) => [0.2, 0.35, 0.5, 0.65, 0.8].map((f) => a + (z - a) * f);
  const side = (/** @type {[number, number, number, number][]} */ points) =>
    +Math.min(...points.map(([x, y, ox, oy]) => contrast(at(x, y), at(ox, oy)))).toFixed(2);
  // The pixel rows and columns the 1px edges cover.
  const [t, b] = [Math.floor(top + 0.5) + inset, Math.floor(bottom - 0.5) - inset];
  const [l, r] = [Math.floor(left + 0.5) + inset, Math.floor(right - 0.5) - inset];
  return {
    top: side(along(left + 6, right - 6).map((x) => [x, t, x, top - 3])),
    bottom: side(along(left + 6, right - 6).map((x) => [x, b, x, bottom + 3])),
    left: side(along(top + 6, bottom - 6).map((y) => [l, y, left - 3, y])),
    right: side(along(top + 6, bottom - 6).map((y) => [r, y, right + 3, y])),
  };
}

test('the heading fields keep four edges in the sheet', { skip: !findChrome(), timeout: 240000 }, async (t) => {
  const { evaluate, open, wait, still, send, shot } = await keepFormOpen(await devLooks(t));
  // A headless page has no focus of its own; this gives it focus, so a focused box shows its ring.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  /** Brings a box into view after the sheet's first paint, then reads its four edges from a screenshot. */
  const read = async (/** @type {string} */ name, inset = 0) => {
    await evaluate(`(${BOX(name)}.scrollIntoView({ block: 'center' }), true)`);
    for (let i = 0; i < 4; i++) await still();
    const rect = await evaluate(RECT(name));
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    return edges(pngPixels(Buffer.from(data, 'base64')), rect, inset);
  };
  const strong = (/** @type {string} */ what, /** @type {Record<string, number>} */ sides) => {
    t.diagnostic(`${what}: ${JSON.stringify(sides)}`);
    for (const [side, ratio] of Object.entries(sides)) assert.ok(ratio >= 3, `${what}: ${side} edge at ${ratio}:1`);
  };
  for (const at of LOOKS) {
    const look = lookName(at);
    await t.test(look, async () => {
      await open(at);
      await evaluate(`(${EDITOR}.select(['h1']), true)`);
      await wait(`!document.querySelector('div[data-block-type=heading]').hidden`);
      await still();
      assert.equal(await evaluate(`${BOX('anchor')}.value`), '', 'Link target starts empty');
      for (const name of NAMES) strong(`${look} ${name}`, await read(name));
      await shot('inspector-edges');
      await evaluate(`(${BOX('heading')}.focus(), true)`);
      assert.equal(await evaluate(`${BOX('heading')}.matches(':focus-visible')`), true, 'Heading has focus');
      strong(`${look} heading with focus`, await read('heading'));
      assert.equal(await evaluate(`(() => {
        const box = ${BOX('heading')}, sample = document.createElement('span');
        sample.style.background = 'var(--ui-background)';
        box.parentElement.append(sample);
        const same = getComputedStyle(box).backgroundColor === getComputedStyle(sample).backgroundColor;
        sample.remove();
        return same;
      })()`), true, 'the focused editable field has the page ground');
      // The next pixel in is also part of the focus ring.
      strong(`${look} heading focus ring`, await read('heading', 1));
      await shot('inspector-edges-focus');
      const apply = async () => {
        await still();
        return evaluate(`(() => {
          const button = document.querySelector('.inspector [aria-label=Apply] [data-slot=button]');
          const style = getComputedStyle(button), rect = button.getBoundingClientRect();
          return { disabled: button.hasAttribute('data-disabled'), ink: style.color,
            face: [style.backgroundColor, style.fontWeight, rect.width, rect.height] };
        })()`);
      };
      const before = await apply();
      assert.equal(before.disabled, true);
      assert.notEqual(before.face[0], 'rgba(0, 0, 0, 0)', 'even disabled, Apply has a ground');
      await evaluate(`(() => { const box = ${BOX('heading')}; box.value = 'A walk in the hills';
        box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const after = await apply();
      assert.equal(after.disabled, false);
      assert.notEqual(after.ink, before.ink);
      assert.deepEqual(after.face, before.face, 'only the ink changes when Apply becomes available');
      await evaluate(`(() => { const box = ${BOX('heading')}; box.value = '';
        box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await wait(`${BOX('heading')}.hasAttribute('data-invalid')`);
      strong(`${look} emptied heading`, await read('heading'));
      await shot('inspector-edges-error');
    });
  }
});
