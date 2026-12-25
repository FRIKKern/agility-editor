// A press with the mouse in words or a picture never moves the page: what was pressed is in sight, its text may be
// opening under the mouse, and a second click may follow. By the block's handle, or by Escape from its text, the block
// comes out from under the panel, and no further. By key, or after a press on something else, it comes in whole.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function page() {
  const { window } = new JSDOM('<bp-agility></bp-agility><aside class="inspector"></aside><div class="details"></div>');
  const doc = window.document, inspector = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const editor = /** @type {any} */ (Object.assign(doc.querySelector('bp-agility'), { section: createM1Page(),
    selected: [], readOnly: false, apply: () => true, focusBlock: () => true }));
  const details = doc.querySelector('.details');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  /** @type {any} */ let onSaved;
  try {
    onSaved = mountBlockInspector(/** @type {any} */ ({ doc, editor, details, inspector, nav: details,
      getDraft: () => undefined, isBusy: () => false, onBusy: () => () => {}, setFields: () => {} }));
  } finally { Reflect.deleteProperty(globalThis, 'DOMParser'); }
  const select = (/** @type {string} */ id) => {
    editor.selected = [id];
    editor.dispatchEvent(new window.Event('bp-agility:select'));
  };
  const canvas = editor.appendChild(doc.createElement('div')), block = canvas.appendChild(doc.createElement('div'));
  canvas.dataset.slot = 'agility-canvas';
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'h1' });
  block.tabIndex = -1;
  const grip = block.appendChild(doc.createElement('span'));
  grip.dataset.grip = '';
  const seen = { lifts: 0, moved: 0, top: 0, bottom: 0, sheet: true };
  block.scrollIntoView = () => { seen.lifts++; };
  /** @type {any} */ (window).scrollBy = (/** @type {{ top: number }} */ { top }) => {
    seen.moved += top;
    seen.top -= top;
    seen.bottom -= top;
  };
  block.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: seen.top, bottom: seen.bottom });
  inspector.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 700 });
  const style = window.getComputedStyle;
  window.getComputedStyle = (node) => node === inspector ? /** @type {any} */ ({ position: 'sticky',
    bottom: seen.sheet ? '0px' : 'auto' }) : style(node);
  const press = (/** @type {string} */ pointerType, at = block) => {
    for (const type of ['pointerdown', 'pointerup']) {
      at.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), { pointerType }));
      if (type === 'pointerdown' && block.contains(at)) select('h1');
    }
  };
  const key = (/** @type {string} */ name, more = {}) => block.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true, ...more }));
  /** Its text opens and takes the focus, or closes and gives it back. */
  const focus = () => {
    block.blur();
    block.focus();
  };
  const at = (/** @type {number} */ top, /** @type {number} */ bottom, sheet = true) =>
    Object.assign(seen, { lifts: 0, moved: 0, top, bottom, sheet });
  return { window, editor, block, grip, seen, press, key, focus, at, select, saved: onSaved };
}

test('what is pressed with a mouse stays where it is, until the author does something else', () => {
  const { editor, seen, press, key, focus, at, select, saved } = page();
  // Under the panel's edge, and taller than the room with its top above the window.
  for (const [top, bottom] of [[600, 800], [-60, 900]]) {
    at(top, bottom);
    press('mouse');
    // Its text opens, a capital letter comes, and a save ends.
    focus();
    for (const name of ['Shift', 'A', 'Dead', 'AltGraph', '@']) key(name);
    select('h1');
    saved();
    assert.deepEqual([seen.lifts, seen.moved], [0, 0], `${top}: by mouse nothing moves`);
    key('ArrowDown');
    select('h1');
    assert.equal(seen.lifts, 1, 'by key it comes into view');
    press('mouse');
    key('z', { ctrlKey: true });
    select('h1');
    assert.equal(seen.lifts, 2, 'and by Undo');
    press('mouse');
    press('mouse', editor);
    select('h1');
    assert.equal(seen.lifts, 3, 'and so it does after a press on something else');
    press('touch');
    assert.equal(seen.lifts, 4, 'by finger as before, once it is up');
  }
});

test('after a drag by finger the page moves at once, and not a moment later under the block that lands', () => {
  const { window, editor, block, seen, at, select } = page();
  /** @type {HTMLElement} */ (window.document.querySelector('.inspector')).style.visibility = 'hidden';
  const send = (/** @type {string} */ type) => block.dispatchEvent(Object.assign(new window.Event(type,
    { bubbles: true }), { pointerType: 'touch' }));
  at(600, 800);
  for (const drag of [false, true]) {
    send('pointerdown');
    select('h1');
    const ghost = window.document.createElement('div');
    ghost.dataset.slot = 'agility-ghost';
    if (drag) editor.append(ghost);
    const was = seen.lifts;
    send('pointerup');
    assert.equal(seen.lifts - was, Number(drag), drag ? 'a drag' : 'a tap can be the first of two');
    ghost.remove();
  }
});

/** What is about the block, and not about its words. @type {Record<string, (me: ReturnType<typeof page>) => void>} */
const ABOUT = {
  'the handle': ({ press, grip }) => press('mouse', grip),
  'Escape from the text that was pressed': ({ press, focus, key }) => {
    press('mouse');
    focus();
    key('Escape');
    focus();
  },
};
for (const [what, act] of Object.entries(ABOUT)) {
  test(`${what} brings the block out from under the panel, once and no further`, () => {
    const me = page(), { seen, at, select, saved } = me;
    at(600, 800);
    act(me);
    assert.deepEqual([seen.moved, seen.bottom, seen.lifts], [104, 696, 0], 'clear of the panel, and of its own frame');
    // The save ends after the author has scrolled on.
    seen.bottom = 900;
    saved();
    select('h1');
    assert.equal(seen.moved, 104, 'once');
    // Too tall for the room: its first words stay.
    at(200, 1200);
    act(me);
    assert.deepEqual([seen.moved, seen.top], [184, 16]);
    for (const [top, bottom] of [[-60, 650], [-60, 900], [300, 700]]) {
      at(top, bottom);
      act(me);
      assert.deepEqual([seen.moved, seen.lifts], [0, 0], `${top} to ${bottom}: nothing to gain`);
    }
    // Beside the page the panel covers nothing.
    for (const [top, bottom] of [[-60, 288], [600, 900]]) {
      at(top, bottom, false);
      act(me);
      assert.deepEqual([seen.moved, seen.lifts], [0, 0], `beside the page, ${top} to ${bottom}`);
    }
  });
}

test('a drop moves nothing, and the wheel leaves the page to the author', () => {
  const { window, editor, grip, block, seen, at, press, saved, focus } = page();
  at(600, 800);
  const ghost = editor.appendChild(window.document.createElement('div'));
  ghost.dataset.slot = 'agility-ghost';
  press('mouse', grip);
  ghost.remove();
  focus();
  saved();
  assert.equal(seen.moved, 0, 'dropped');
  at(600, 690);
  press('mouse', grip);
  block.dispatchEvent(new window.Event('wheel', { bubbles: true }));
  at(600, 800);
  saved();
  assert.equal(seen.moved, 0, 'scrolled');
});

/** The block chosen by key and in its place, with the focus. `scroll`, by wheel: the page now stands at `y`, the block
 * from `top` to `bottom`, and the page is `told` of it, or is not yet. `told` alone: the event that was on its way. */
function chosenByKey() {
  const me = page(), { window, seen, key, select, block, at } = me;
  const told = () => { window.dispatchEvent(new window.Event('scroll')); };
  const stand = (/** @type {number} */ y) =>
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: y });
  at(400, 450);
  key('ArrowDown');
  select('h1');
  block.focus();
  assert.deepEqual([seen.lifts, seen.moved], [0, 0], 'it is in its place');
  const move = (/** @type {number} */ top, /** @type {number} */ bottom) => Object.assign(seen, { top, bottom });
  const scroll = (/** @type {number} */ y, /** @type {number} */ top, /** @type {number} */ bottom, tell = true) => {
    window.dispatchEvent(new window.Event('wheel'));
    stand(y);
    move(top, bottom);
    if (tell) told();
  };
  /** Draws the canvas anew: another element for the same block, which gets the focus. */
  const redraw = () => {
    const now = /** @type {any} */ (block.cloneNode(true));
    now.scrollIntoView = block.scrollIntoView;
    now.getBoundingClientRect = block.getBoundingClientRect;
    const canvas = block.parentElement;
    block.blur();
    block.remove();
    canvas.append(now);
    now.focus();
    assert.equal(window.document.activeElement, now);
  };
  return { ...me, told, stand, move, scroll, redraw };
}

for (const [where, top, bottom] of /** @type {const} */ ([['above', -400, -350], ['below', 1200, 1250],
  ['half out', -20, 30], ['taller than the room, and read to its middle', -300, 900]])) {
  test(`a save leaves the page where the author scrolled it: the block is ${where}`, () => {
    for (const tell of [true, false]) {
      const { seen, scroll, saved, redraw } = chosenByKey();
      scroll(800, top, bottom, tell);
      saved();
      assert.equal(seen.lifts, 0, tell ? 'scrolled' : 'scrolled in the frame of the answer');
      redraw();
      saved();
      assert.equal(seen.lifts, 0, 'nor when the answer draws the canvas anew');
    }
  });
}

test('a block that a save pushes out comes back, wherever the page was scrolled before', () => {
  /** @type {Record<string, (me: ReturnType<typeof chosenByKey>) => void>} */
  const before = {
    'not scrolled': () => {},
    'scrolled, with the block still whole': ({ scroll }) => scroll(100, 300, 350),
    'scrolled away and back to the very same place': ({ scroll }) => {
      scroll(800, -400, -350);
      scroll(0, 400, 450);
    },
    'scrolled away, then a key': ({ scroll, key }) => {
      scroll(800, -400, -350);
      key('ArrowDown');
    },
    'scrolled away, then a key before the page is told': ({ scroll, key, told }) => {
      scroll(800, -400, -350, false);
      key('ArrowDown');
      told();
    },
  };
  for (const [what, act] of Object.entries(before)) {
    for (const drawn of [false, true]) {
      const me = chosenByKey();
      act(me);
      me.move(680, 730);
      if (drawn) me.redraw(); else me.saved();
      assert.equal(me.seen.lifts, 1, `${what}${drawn ? ', drawn anew' : ''}`);
    }
  }
});

test('the page’s own scroll to the block, told of after a save has pushed it, is not the author’s', () => {
  const { window, block, seen, stand, move, told, select, saved, key } = chosenByKey();
  block.scrollIntoView = () => {
    seen.lifts++;
    stand(300);
    move(640, 690);
  };
  window.dispatchEvent(new window.Event('wheel')); // the author's own scroll isn't over yet
  move(900, 950);
  select('h1');
  assert.equal(seen.lifts, 1);
  move(680, 730);
  told();
  saved();
  assert.equal(seen.lifts, 2);
  key('Shift'); // now it is
  stand(500);
  move(-400, -350);
  told();
  saved();
  assert.equal(seen.lifts, 3, 'nor is one that nobody’s hand made');
});
