// On an article no move lays a block over one it didn't cover before, whatever is chosen and however it is moved.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { wouldCover } from '../canvas/covered.js';
import { lying, open, uneven } from './rows-harness.mjs';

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

test('an edge pulled out may cover the next block; pulled with Alt it also goes the other way, and may not', () => {
  const page = open(columnsPage(2));
  equal(page.drag(['c1p'], 40, 0, true, true), 'not-allowed');
  equal(page.note(), 'That would cover Image “c0p”.');
  deepEqual(page.el.section, page.before);
  equal(page.drag(['c0p'], 40, 0, false, true), '');
  deepEqual(page.el.section.layout.frames.wide.places.c0p.area, [3, 5, 4, 14]);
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

for (const ids of [['quote'], ['quote', 'button']]) {
  test(`${ids.length} copied with Alt: the note does not say that they moved`, () => {
    const page = open(columnsPage(2)), { length } = page.before.blocks;
    page.drag(ids, 0, 120, true);
    equal(page.el.section.blocks.length, length + ids.length);
    equal(page.note(), '');
  });
}

test('a block copied with Alt: the note does not say that it moved', () => {
  const page = open(columnsPage(2)), { length } = page.before.blocks;
  page.drag(['quote'], 0, 120, true);
  equal(page.el.section.blocks.length, length + 1);
  equal(page.note(), '');
});

test('a drag sideways says what Alt with a side arrow says', () => {
  const [dragged, pressed] = [open(columnsPage(2)), open(columnsPage(2))];
  dragged.drag(['quote'], -40, 0);
  pressed.alt(['quote'], 'ArrowLeft');
  deepEqual(dragged.el.section, pressed.el.section);
  deepEqual([dragged.note(), pressed.note()], ['Row 6, column 4.', 'Row 6, column 4.']);
});

test('an old overlap on an article that gets larger is said; one that stays or shrinks is not', () => {
  const page = columnsPage(2), { places } = page.layout.frames.wide;
  places.quote.area = [5, 5, 6, 8];
  places.button.area = [7, 5, 8, 9];
  const on = open(page);
  on.drag(['quote'], 80, 0);
  equal(on.note(), '');
  places.quote.area = [5, 4, 6, 8];
  const less = open(page);
  less.drag(['quote'], -40, 0);
  deepEqual([less.el.section.layout.frames.wide.places.quote.area, less.note()], [[5, 3, 6, 7], '']);
  less.alt(['quote'], 'ArrowLeft');
  equal(less.note(), 'Row 5, column 2.');
  places.quote.area = [6, 5, 8, 9];
  places.button.area = [7, 8, 8, 12];
  const more = open(page);
  more.drag(['quote'], 40, 0);
  equal(more.note(), 'Moved Paragraph “quote”. Lies under Paragraph “button”. Undo takes it back.');
});

test('every shape, one block or two, by key and by drag: never a new overlap, and what is refused stays', () => {
  const seen = { moved: 0, refused: 0 };
  for (const make of [uneven, lying]) {
    const had = Object.fromEntries(['wide', 'compact'].map((frame) => [frame, overlaps(make(), frame)]));
    const names = make().blocks.map(({ id }) => id);
    for (const frame of ['wide', 'compact']) for (const [i, id] of names.entries()) {
      for (const ids of [[id], [id, names[(i + 3) % names.length]]]) {
        for (const move of [['ArrowDown', 2], [0, -80], [120, 200]]) {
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
  ok(seen.moved > 15 && seen.refused > 15, JSON.stringify(seen));
});

test('in little room a refused move is said without names: one block by its type, several by their number', () => {
  const page = columnsPage(3), moved = (/** @type {string} */ id, /** @type {number[]} */ area) =>
    wouldCover(page, [{ op: 'place', section: 's', frame: 'wide', id, area }], 'wide', [id]);
  deepEqual(moved('c0p', [3, 6, 4, 12]), { text: 'That would cover Image “c1p”.',
    how: { short: 'That would cover Image.' } });
  deepEqual(moved('quote', [5, 5, 6, 21]), { text: 'That would cover Paragraph “c0t” and 2 more blocks.',
    how: { short: 'That would cover 3 blocks.' } });
  equal(moved('button', [8, 5, 9, 21]), null);
});
