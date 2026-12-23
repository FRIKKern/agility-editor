// Where a carried block lands in an article: its edge in front, and the middles of the others, decide.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

/** The page with its blocks drawn under each other, the one `chosen`. @param {string} chosen
 * @param {object} [app] what an app that decides says of itself */
function open(chosen, app) {
  const page = startPage(), { el, doc, details } = mount({ frame: 'wide', ...app }, page);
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
  /** The block the line stood at when it was let go, and whether it was over it. */ let line = '';
  const drag = (/** @type {string} */ id, /** @type {number} */ from, /** @type {number} */ to) => {
    for (const [type, y] of /** @type {const} */ ([['pointerdown', from], ['pointermove', to], ['pointerup', to]])) {
      if (type === 'pointerup') line = canvas.querySelector('[data-at]')?.getAttribute('data-at') ?? 'none';
      dispatchFrom(type === 'pointerdown' ? block(id) : canvas, type,
        { isPrimary: true, button: 0, pointerId: 7, clientX: 300, clientY: y, shiftKey: false });
    }
  };
  /** The order the author was shown: the carried block where the line stood. */
  const shown = () => {
    const order = page.blocks.map((b) => b.id), rest = order.filter((id) => id !== chosen);
    const [at, over] = line.split(' ');
    if (line !== 'none') rest.splice(rest.indexOf(order[Number(at)]) + Number(over === 'false'), 0, chosen);
    return (line === 'none' ? order : rest).join();
  };
  return { el, details, drag, shown, order: () => el.section.blocks.map((/** @type {any} */ b) => b.id).join() };
}

/** What is carried, from where, to where, and the order then. The title is drawn from 0 to 90, the text to 166, the
 * picture to 366 and the button to 420. @type {readonly [string, number, number, string][]} */
const DROPS = [
  // Down, the lower edge must pass a middle: 128, 266 and 393.
  ['p1', 130, 229, 'h1,p1,img,a1'], ['p1', 130, 231, 'h1,img,p1,a1'], ['p1', 130, 356, 'h1,img,p1,a1'],
  ['p1', 130, 358, 'h1,img,a1,p1'], ['h1', 40, 77, 'h1,p1,img,a1'], ['h1', 40, 79, 'p1,h1,img,a1'],
  ['h1', 40, 217, 'p1,img,h1,a1'], ['h1', 40, 900, 'p1,img,a1,h1'], ['img', 260, 286, 'h1,p1,img,a1'],
  ['img', 260, 288, 'h1,p1,a1,img'],
  // Up, the upper one: 266, 128 and 45.
  ['p1', 130, 86, 'h1,p1,img,a1'], ['p1', 130, 84, 'p1,h1,img,a1'], ['img', 260, 223, 'h1,p1,img,a1'],
  ['img', 260, 221, 'h1,img,p1,a1'], ['img', 260, 138, 'img,h1,p1,a1'], ['a1', 400, 299, 'h1,p1,a1,img'],
  ['a1', 400, 78, 'a1,h1,p1,img'],
  // Where in the block the hand is counts for nothing.
  ['img', 170, 198, 'h1,p1,a1,img'], ['img', 360, 388, 'h1,p1,a1,img'], ['img', 360, 321, 'h1,img,p1,a1']];

// Before, a carried block always passed the one under the pointer. Barely over a tall picture it then landed far below
// the window, and a tall picture that was held in the middle went nowhere before the hand was out of it.
test('it goes past a block when the edge in front has passed its middle, and keeps its columns', () => {
  const columns = (/** @type {any} */ section) => Object.fromEntries(Object.entries(section.layout.frames.wide.places)
    .map(([id, { area }]) => [id, [area[1], area[3]]]));
  for (const [id, from, to, order] of DROPS) {
    const { el, drag, shown, order: now } = open(id), before = columns(el.section), was = now();
    drag(id, from, to);
    assert.equal(now(), order, `${id} to ${to}`);
    assert.equal(shown(), order, 'where the line stood');
    assert.deepEqual(columns(el.section), before);
    if (order === was) continue;
    el.undo();
    assert.equal(now(), was);
  }
});

test('an app that decides gets the place the line showed: a yes puts it there, and a no leaves it', async () => {
  for (const yes of [true, false]) for (const [id, from, to, order] of DROPS) {
    const { el, details, drag, shown, order: now } = open(id, { contract: '0.2' }), was = now();
    /** @type {(() => void)[]} */ const answers = [];
    el.accept = () => new Promise((done, no) => {
      answers.push(() => { if (yes) done({ rev: 'theirs', field_revs: {} }); else no(new Error('no')); });
    });
    drag(id, from, to);
    assert.equal(shown(), order);
    assert.equal(now(), was, 'nothing before the answer');
    assert.equal(answers.length, Number(order !== was));
    answers[0]?.();
    await new Promise((done) => setTimeout(done));
    assert.equal(details('error').length, Number(!yes && order !== was));
    assert.equal(now(), yes ? order : was, `${yes} ${id} to ${to}`);
  }
});
