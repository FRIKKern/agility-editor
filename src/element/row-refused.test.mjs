// On an article no move lays a block over one it didn't cover before, whatever is chosen and however it is moved.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

/** The editor on `page`, with rows and columns of 40 px. @param {any} page */
function open(page, frame = 'wide') {
  const { el, doc } = mount({ frame }, page), before = el.section;
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const node = (/** @type {string} */ id) => /** @type {any} */ (el.querySelector(`[data-block-id="${id}"]`));
  doc.defaultView.getComputedStyle = () => ({ gridTemplateColumns: '30px '.repeat(frame === 'wide' ? 24 : 8),
    columnGap: '10px', rowGap: '10px', gridTemplateRows: '30px '.repeat(14), borderLeftWidth: '0px',
    borderTopWidth: '0px' });
  let held;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: (n) => { held = n; },
    hasPointerCapture: (n) => held === n, releasePointerCapture: () => { held = null; } });
  return {
    el, before, note: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '',
    order: () => drawnOrder(el.section, frame).split('\0').join(' '),
    /** Drags the chosen blocks by px. */
    drag(/** @type {string[]} */ ids, /** @type {number} */ x, /** @type {number} */ y, altKey = false) {
      for (const { id } of el.section.blocks) {
        const [r0, c0, r1, c1] = node(id).getAttribute('data-area').split(',').map(Number);
        node(id).getBoundingClientRect = () => ({ left: (c0 - 1) * 40, top: (r0 - 1) * 40,
          width: (c1 - c0) * 40 - 10, height: (r1 - r0) * 40 - 10 });
      }
      el.select(ids);
      const send = (type, target, dx, dy) => dispatchFrom(target, type, { isPrimary: true, button: 0, pointerId: 3,
        clientX: 400 + dx, clientY: 200 + dy, shiftKey: false, altKey });
      send('pointerdown', node(ids[0]), 0, 0);
      send('pointermove', canvas, x, y);
      const { cursor } = canvas.style;
      send('pointerup', canvas, x, y);
      return cursor;
    },
    alt(/** @type {string[]} */ ids, /** @type {string} */ key, times = 1) {
      el.select(ids);
      node(ids[0]).focus();
      for (let i = 0; i < times; i++) dispatchFrom(doc.activeElement, 'keydown', { key, altKey: true });
      dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false });
    },
    press(/** @type {string} */ key, shiftKey = false) {
      dispatchFrom(doc.activeElement, 'keydown', { key, shiftKey });
    },
  };
}

/** Pages the rows' own rule has no say on: uneven rows, and an old page where a block lies on others. */
function uneven() {
  const page = columnsPage(2);
  page.layout.frames.wide.places.c0p.area = [3, 5, 5, 13];
  page.layout.frames.wide.places.c0h.area = [5, 5, 6, 13];
  page.layout.frames.wide.places.c0t.area = [5, 13, 6, 21];
  page.layout.frames.wide.places.c1p.area = [3, 13, 4, 21];
  page.layout.frames.wide.places.c1h.area = [4, 13, 5, 21];
  page.layout.frames.wide.places.c1t.area = [8, 13, 9, 21];
  return page;
}
function lying() {
  const page = columnsPage(2);
  page.layout.frames.wide.places.quote.area = [5, 5, 6, 21];
  return page;
}

test('a part of a row, by key or by drag: nothing changes, and it says why', () => {
  for (const n of [2, 3, 4]) for (const ids of [['c0p', 'c0h'], ['title', 'c0p'], ['c0p', 'c1p']]) {
    for (const how of ['ArrowDown', 'drag']) {
      const page = open(columnsPage(n)), what = `${n} ${ids} ${how}`;
      if (how === 'drag') equal(page.drag(ids, 0, 40), 'not-allowed', what);
      else page.alt(ids, how);
      deepEqual(page.el.section, page.before, what);
      ok(/^That would cover (Heading|Image|Paragraph) “.+”( and \d more blocks?)?\.$/.test(page.note()),
        `${what}: ${page.note()}`);
      equal(page.el.undo(), false, `${what}: no step to undo`);
    }
  }
});

test('a copy is not laid on a row, nor on the block it is made from; on free ground it is made', () => {
  const page = open(columnsPage(2));
  equal(page.drag(['quote'], 0, -120, true), 'not-allowed');
  equal(page.note(), 'That would cover Image “c0p” and 1 more block.');
  page.drag(['c0p'], 320, 0, true);
  equal(page.note(), 'That would cover Image “c1p”.');
  page.drag(['c0p'], 40, 0, true);
  equal(page.note(), 'That would cover Image “c0p” and 1 more block.');
  deepEqual(page.el.section, page.before);
  equal(page.drag(['button'], 0, 40, true), '');
  equal(page.el.section.blocks.length, page.before.blocks.length + 1);
});

test('blocks lifted with Space stay where they were when the drop would cover another', () => {
  for (const ids of [['quote'], ['quote', 'button']]) {
    const page = open(columnsPage(2));
    page.alt(ids, 'Shift', 0);
    for (const key of [' ', 'ArrowUp', ' ']) page.press(key);
    deepEqual(page.el.section, page.before);
    ok(/put back\. That would cover Paragraph “c0t” and 1 more block\.$/.test(page.note()), page.note());
  }
});

test('a lifted block that is made larger may cover the next one, as it may when it is not lifted', () => {
  const page = open(columnsPage(2));
  page.alt(['quote'], 'Shift', 0);
  page.press(' ');
  page.press('ArrowDown', true);
  page.press(' ');
  deepEqual(page.el.section.layout.frames.wide.places.quote.area, [6, 5, 8, 21]);
});

test('chosen blocks with others between them: 4 px moves nothing, and down never moves one up', () => {
  const still = open(columnsPage(2));
  still.drag(['title', 'quote'], 0, 5);
  deepEqual([still.el.section, still.note()], [still.before, '']);
  still.drag(['title', 'quote'], 0, 40);
  deepEqual(still.el.section, still.before);
  ok(still.note().startsWith('That would cover Image “c0p”'), still.note());
});

test('what is first or last is said as it is drawn in this layout', () => {
  const phone = open(columnsPage(2), 'compact');
  phone.alt(['c0p'], 'ArrowUp');
  phone.alt(['c0p'], 'ArrowUp');
  equal(phone.note(), 'Image “c0p” is already the first block.');
  phone.alt(['quote'], 'ArrowDown');
  phone.alt(['quote'], 'ArrowDown');
  equal(phone.note(), 'Paragraph “quote” is already the last block.');
});

test('after a drag the note counts the blocks as they are drawn, and says that one left its row', () => {
  const page = open(columnsPage(3));
  page.drag(['c0p'], 240, 0);
  equal(page.order().split(' ').indexOf('c0p'), 2);
  ok(page.note().startsWith('Moved Image “c0p”. Block 3 of 12.'), page.note());
  const out = open(columnsPage(3));
  out.drag(['c1p'], -240, -80);
  equal(out.note(), 'Moved Image “c1p” out of the row, to a line of its own above it. The phone page follows.');
  const under = open(columnsPage(3));
  under.drag(['c1t'], 0, 65);
  equal(under.note(),
    'Moved Paragraph “c1t” out of the row, to a line of its own below it. The phone page follows.');
});

test('a drop with the mouse says what a key says, also when the phone has an order of its own', () => {
  for (const ids of [['quote'], ['quote', 'button']]) for (const order of ['article', 'separate']) {
    const [dragged, pressed] = [0, 1].map(() => {
      const page = columnsPage(2);
      page.layout.compactOrder = order;
      return open(page);
    });
    dragged.drag(ids, 0, -120);
    pressed.alt(ids, 'ArrowUp');
    equal(dragged.note(), pressed.note());
    ok(/^Moved .+\. Blocks? 2/.test(dragged.note()), dragged.note());
  }
});

test('an old overlap on an article that gets larger is said; one that stays or shrinks is not', () => {
  const page = columnsPage(2), { places } = page.layout.frames.wide;
  places.quote.area = [5, 5, 6, 8];
  places.button.area = [7, 5, 8, 9];
  const on = open(page);
  on.drag(['quote'], 80, 0);
  equal(on.note(), '');
  const less = open(on.el.section);
  less.alt(['quote'], 'ArrowRight');
  equal(on.note(), '');
  places.quote.area = [6, 5, 8, 9];
  places.button.area = [7, 8, 8, 12];
  const more = open(page);
  more.drag(['quote'], 40, 0);
  equal(more.note(), 'Moved Paragraph “quote”. Lies under Paragraph “button”. Undo takes it back.');
});

test('every shape, one block or two, by key and by drag: never a new overlap, and what is refused stays', () => {
  const seen = { moved: 0, refused: 0 };
  for (const make of [() => columnsPage(4), uneven, lying]) {
    const had = Object.fromEntries(['wide', 'compact'].map((frame) => [frame, overlaps(make(), frame)]));
    const names = make().blocks.map(({ id }) => id);
    for (const frame of ['wide', 'compact']) for (const [i, id] of names.entries()) {
      for (const ids of [[id], [id, names[(i + 3) % names.length]]]) {
        for (const move of [['ArrowUp', 1], ['ArrowDown', 2], [0, -80], [0, 40], [120, 200]]) {
          const page = open(make(), frame), what = `${make.name} ${frame} ${ids} ${move}`;
          if (typeof move[0] === 'string') page.alt(ids, move[0], Number(move[1]));
          else page.drag(ids, move[0], Number(move[1]));
          for (const each of ['wide', 'compact']) {
            deepEqual(overlaps(page.el.section, each).filter((pair) => !had[each].includes(pair)
              && !had[each].includes(pair.split(' on ').reverse().join(' on '))), [], what);
          }
          const same = JSON.stringify(page.el.section) === JSON.stringify(page.before);
          if (page.note().startsWith('That would cover') && same) seen.refused++;
          else if (!same) seen.moved++;
        }
      }
    }
  }
  ok(seen.moved > 100 && seen.refused > 100, JSON.stringify(seen));
});
