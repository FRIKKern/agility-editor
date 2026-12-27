// Advice to use Alt belongs to the layout it was worked out from. However the layout changes, the note is gone or
// still true. A note about what happened, or about a lift that goes on, stays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { articleFlow } from '../canvas/article-flow.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

const ALONG = '2 blocks selected. Alt+Up or Alt+Down moves them together.';
/** The heading and its text, half as wide as the column, `left` columns in. */
const areas = left => ({ h1: [1, left, 4, left + 8], p1: [4, left, 6, left + 8] });
/** @returns {any[]} */
const place = left => Object.entries(areas(left)).map(([id, area]) =>
  ({ op: 'place', section: 's1', frame: 'wide', id, area }));

function open(left = 5, attrs = {}, edit = page => page) {
  const page = edit(startPage()), { places } = page.layout.frames.wide;
  for (const [id, area] of Object.entries(areas(left))) places[id].area = /** @type {any} */ (area);
  const { el, doc, details } = mount({ frame: 'wide', ...attrs }, page);
  const block = id => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`));
  const canvas = /** @type {HTMLElement} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const press = (key, props = {}) => dispatchFrom(doc.activeElement, 'keydown', { key, ...props });
  return {
    el, doc, details, block, canvas, press,
    release: () => dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false }),
    note: () => el.querySelector('[data-slot="agility-key-note"]').textContent,
    lifted: () => canvas.querySelectorAll('[aria-grabbed="true"]').length,
    choose() { el.focusBlock('h1'); press('ArrowDown', { shiftKey: true }); },
  };
}

/** Drags the chosen blocks one column to the left. @param {ReturnType<typeof open>} page */
function drag({ el, doc, block, canvas }) {
  const tops = [0, 90, 166, 366, 420];
  doc.defaultView.getComputedStyle = () => ({
    gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px 30px 30px 38px 38px 66px 66px 68px 54px',
    borderLeftWidth: '0px', borderTopWidth: '0px',
  });
  let held;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: n => { held = n; },
    hasPointerCapture: n => held === n, releasePointerCapture: () => { held = null; },
  });
  el.section.blocks.forEach(({ id }, i) => Object.assign(block(id), {
    getBoundingClientRect: () => ({ left: 120, top: tops[i], width: 240, height: tops[i + 1] - tops[i] }),
  }));
  const pointer = (type, target, x) => dispatchFrom(target, type,
    { isPrimary: true, button: 0, pointerId: 7, clientX: x, clientY: 40, shiftKey: false });
  pointer('pointerdown', block('h1'), 200);
  // Three columns, and more than the 80 px a hand can slip sideways in an article.
  pointer('pointermove', canvas, 118);
  pointer('pointerup', canvas, 118);
}

/** @param {ReturnType<typeof open>} page @param {string} at */
function goneOrTrue({ el, note, lifted }, at) {
  const text = note();
  if (/\bAlt\b/.test(text)) assert.ok(articleFlow(el.section, el.frame, el.selected), at + ': ' + text);
  if (/Space/.test(text)) assert.ok(lifted(), at + ': ' + text);
}

const NOTES = {
  'choosing with Shift': page => { page.choose(); assert.equal(page.note(), ALONG); },
  'a size that would cover': page => {
    page.choose();
    page.press('ArrowDown', { altKey: true, shiftKey: true });
    page.release();
    assert.equal(page.note(), 'Alt+Up or Alt+Down moves the selected blocks together.');
  },
  'a lifted step that would cover': page => {
    page.choose();
    page.press(' ');
    page.press('ArrowDown');
    assert.match(page.note(), /Drop them with Space\. Then Alt\+Up/);
  },
  'a lift': page => {
    page.choose();
    page.press(' ');
    assert.match(page.note(), /^Lifted 2 blocks\. Arrows move, Space drops/);
  },
};

const CHANGES = {
  'an arrow, held': page => { page.press('ArrowLeft', { altKey: true }); },
  'an arrow, let go': page => { page.press('ArrowLeft', { altKey: true }); page.release(); },
  'an arrow and a drop': page => { page.press('ArrowLeft', { altKey: true }); page.release(); page.press(' '); },
  'a drag': drag,
  'a step from the Layout panel': page => { assert.ok(page.el.apply(place(4), 'Move')); },
  "someone else's step": page => {
    const { el } = page;
    for (const patch of place(4)) assert.ok(el[STANDALONE_HISTORY]().receive(
      { prevRev: el.rev, rev: el.rev + '1', actor: 'Agent', patch }));
  },
  'the phone': page => { page.el.frame = 'compact'; },
  'another page': page => { page.el.section = startPage(); },
};

for (const [said, say] of Object.entries(NOTES)) for (const [change, run] of Object.entries(CHANGES)) {
  test(`the note from ${said}, then ${change}: gone, or still true`, () => {
    const page = open();
    say(page);
    run(page);
    goneOrTrue(page, change);
    // What the held arrow shows is not in the section yet, so ask for the words themselves.
    if (said !== 'a lift') assert.doesNotMatch(page.note(), /\bAlt\b/);
    page.release();
    goneOrTrue(page, change + ', let go');
    assert.deepEqual(page.details('error'), []);
  });
}

for (const [said, say] of Object.entries(NOTES)) {
  test(`the note from ${said}, then Undo and Redo: gone, or still true`, () => {
    const page = open(4);
    assert.ok(page.el.apply(place(5), 'Move into the column'));
    say(page);
    for (const step of ['undo', 'redo']) {
      page.el[step]();
      goneOrTrue(page, step);
    }
  });
}

test('a drag sideways out of the column takes the note away', () => {
  const page = open();
  page.choose();
  drag(page);
  assert.deepEqual(page.el.section.layout.frames.wide.places.h1.area, [1, 2, 4, 10]);
  assert.deepEqual(page.el.selected, ['h1', 'p1']);
  assert.equal(page.note(), '');
});

test('a slow save that settles out of the column takes away the note written meanwhile', async () => {
  const page = open(5, { contract: '0.2' }), { el, press } = page;
  /** @type {any} */ let answer;
  el.accept = () => new Promise(done => { answer = () => done({ rev: '2', field_revs: {} }); });
  el.select(['h1', 'p1']);
  page.block('h1').focus();
  press('ArrowLeft', { altKey: true });
  press('ArrowDown', { shiftKey: true });
  assert.match(page.note(), /^3 blocks selected\./);
  answer();
  await setImmediate();
  assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [1, 4, 4, 12]);
  assert.deepEqual(el.selected, ['h1', 'p1', 'img']);
  assert.equal(page.note(), '');
});

test('the lifted line stays while the blocks are lifted', () => {
  const page = open();
  page.choose();
  page.press(' ');
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) {
    page.press(key);
    assert.match(page.note(), /Space drops, Escape puts back$/);
    assert.equal(page.lifted(), 2);
  }
  page.press(' ');
  assert.equal(page.note(), 'Dropped 2 blocks');
});

test('Ctrl or Cmd with an arrow, which moves nothing, leaves the note', () => {
  const page = open();
  page.choose();
  for (const props of [{ ctrlKey: true }, { metaKey: true }]) {
    page.press('ArrowRight', props);
    assert.equal(page.note(), ALONG);
  }
});

test('a refused save takes the note away with the layout it was worked out from, and says why', async () => {
  const page = open(4, { contract: '0.2' }), { el, press } = page;
  el.accept = async () => { throw new Error('Declined'); };
  el.select(['h1', 'p1']);
  page.block('h1').focus();
  // Held, the blocks are shown one column in, where Alt goes past a block. The page itself has them one column out.
  press('ArrowRight', { altKey: true, shiftKey: true });
  press('ArrowDown', { altKey: true, shiftKey: true });
  assert.equal(page.note(), 'Alt+Up or Alt+Down moves the selected blocks together.');
  page.release();
  await setImmediate();
  assert.equal(page.details('error').length, 1);
  assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [1, 4, 4, 12]);
  assert.equal(page.note(), 'Could not move selected blocks. Declined');
});

// Notes about what happened stay, whatever the block they name says.
const NAME = 'Heading “She said “no” to Alt”';
const named = (article = true) => page => {
  page.blocks[0].heading = 'She said “no” to Alt';
  if (!article) delete page.layout.article;
  return page;
};

for (const [drop, said] of [[' ', 'Dropped ' + NAME], ['Escape', NAME + ' put back']]) {
  test('what a lift ends with stays: ' + said, () => {
    const page = open(5, {}, named());
    page.el.focusBlock('h1');
    for (const key of [' ', 'ArrowRight', drop]) page.press(key);
    assert.equal(page.lifted(), 0);
    assert.ok(page.note().includes(said), page.note());
  });
}

test('an overlap that was said stays when the key is let go', () => {
  const page = open(5, {}, named(false));
  page.el.focusBlock('p1');
  page.press('ArrowUp', { altKey: true });
  const said = page.note();
  assert.ok(/(Covers|Lies under) /.test(said) && said.includes(NAME), said);
  page.release();
  assert.deepEqual(page.el.section.layout.frames.wide.places.p1.area, [3, 5, 5, 13]);
  assert.equal(page.note(), said);
});

test('what a move and its Undo said stays, through a later layout and through a redraw', () => {
  const page = open(5, {}, named()), { el } = page;
  el.focusBlock('h1');
  page.press('ArrowDown', { altKey: true });
  page.release();
  const moved = page.note();
  assert.equal(moved, `Moved ${NAME}. Block 2 of 4. The phone page follows.`);
  const { area } = el.section.layout.frames.wide.places.a1;
  assert.ok(el.apply({ op: 'place', section: 's1', frame: 'wide', id: 'a1',
    area: [area[0] + 1, area[1], area[2] + 1, area[3]] }, 'Move'));
  assert.equal(page.note(), moved);
  el.undo();
  el.undo();
  const undone = page.note();
  assert.ok(undone.includes(NAME), undone);
  el.refreshValues();
  assert.equal(page.note(), undone);
});
