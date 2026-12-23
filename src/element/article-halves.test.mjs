// Where a carried block lands in an article: the middle of the block under the pointer decides.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

/** The page with its blocks drawn under each other, the one `chosen`. @param {string} chosen */
function open(chosen) {
  const page = startPage(), { el, doc } = mount({ frame: 'wide' }, page);
  const block = (/** @type {string} */ id) => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`));
  const canvas = /** @type {HTMLElement} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const tops = [0, 90, 166, 366, 420];
  doc.defaultView.getComputedStyle = () => ({ borderLeftWidth: '0px', borderTopWidth: '0px',
    gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px 30px 30px 38px 38px 66px 66px 68px 54px' });
  /** @type {number | null} */ let held = null;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (/** @type {number} */ n) => { held = n; }, releasePointerCapture: () => { held = null; },
    hasPointerCapture: (/** @type {number} */ n) => held === n });
  page.blocks.forEach(({ id }, i) => Object.assign(block(id), {
    getBoundingClientRect: () => ({ left: 120, top: tops[i], width: 480, height: tops[i + 1] - tops[i] }) }));
  el.select([chosen]);
  const drag = (/** @type {string} */ id, /** @type {number} */ from, /** @type {number} */ to) => {
    for (const [type, y] of /** @type {const} */ ([['pointerdown', from], ['pointermove', to], ['pointerup', to]])) {
      dispatchFrom(type === 'pointerdown' ? block(id) : canvas, type,
        { isPrimary: true, button: 0, pointerId: 7, clientX: 300, clientY: y, shiftKey: false });
    }
  };
  return { el, drag };
}

// Before, a carried block always passed the one under the pointer. Barely over a tall picture it then landed far below
// the window. Now it goes in at the edge nearest the hand. The picture is drawn from 166 to 366, the button to 420.
test('over the upper half of a block it goes in before it, over the lower half after it, in its own columns', () => {
  const columns = (/** @type {any} */ section) => Object.fromEntries(Object.entries(section.layout.frames.wide.places)
    .map(([id, { area }]) => [id, [area[1], area[3]]]));
  for (const [id, from, to, order] of /** @type {const} */ ([['p1', 130, 170, 'h1,p1,img,a1'],
    ['p1', 130, 264, 'h1,p1,img,a1'], ['p1', 130, 268, 'h1,img,p1,a1'], ['p1', 130, 390, 'h1,img,p1,a1'],
    ['p1', 130, 396, 'h1,img,a1,p1'], ['p1', 130, 46, 'h1,p1,img,a1'], ['p1', 130, 44, 'p1,h1,img,a1'],
    ['h1', 40, 264, 'p1,h1,img,a1'], ['h1', 40, 268, 'p1,img,h1,a1'], ['h1', 40, 900, 'p1,img,a1,h1']])) {
    const { el, drag } = open(id), before = columns(el.section);
    drag(id, from, to);
    assert.equal(el.section.blocks.map(b => b.id).join(), order, `${id} to ${to}`);
    assert.deepEqual(columns(el.section), before);
  }
});
