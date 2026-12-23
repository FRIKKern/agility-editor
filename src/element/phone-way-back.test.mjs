// An author who has given the phone page an order of its own goes back to the order the page is read in, also when the
// wide page has columns: one step, one Undo, and from then on the phone page follows again.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { offerOf } from '../chrome/phone-offer.js';
import { open } from './rows-harness.mjs';

const readsAs = (/** @type {any} */ page) => page.blocks.map((/** @type {any} */ { id }) => id).join(' ');
const phone = (/** @type {any} */ page) => drawnOrder(page, 'compact').split('\0').join(' ');
const wide = (/** @type {any} */ page) => page.layout.frames.wide;
/** What the editor offers, wherever it stands. */
const offer = (/** @type {any} */ el) => offerOf(el.querySelector('[data-slot="agility-bar"]')) ?? null;
const press = (/** @type {any} */ el) => { offer(el).follow(); };
const note = (/** @type {any} */ el) => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '';
/** An editor on `page` as it is after a reload, with the steps that were kept. @param {any} el */
function reloaded(el, frame = 'wide') {
  const kept = structuredClone(el[STANDALONE_HISTORY]().snapshot(100));
  const { el: next } = mount({ frame }, JSON.parse(JSON.stringify(el.section)));
  /** @type {any} */ (next)[STANDALONE_HISTORY]().restoreSnapshot(kept);
  return next;
}

test('after a move on the phone page the way back is there, in both layouts, and one Undo takes it back', () => {
  for (const read of ['columns', 'rows']) for (const n of [2, 3, 4]) for (const from of ['compact', 'wide']) {
    const { el, before, alt } = open(columnsPage(n, read), 'compact'), at = `${n} ${read}, ${from}`;
    equal(offer(el), null, 'the same order: no offer');
    alt(['quote'], 'ArrowUp', 3);
    el.setAttribute('frame', from);
    ok(offer(el), at);
    const own = el.section;
    press(el);
    equal(phone(el.section), readsAs(before), at);
    deepEqual([wide(el.section), el.section.blocks], [wide(before), before.blocks], `${at}: the wide page stays`);
    deepEqual([el.section.layout.compactOrder, offer(el), overlaps(el.section, 'compact')], ['article', null, []], at);
    ok(el.undo());
    deepEqual(el.section, own, at);
    ok(offer(el));
    ok(el.redo());
    equal(offer(el), null);
  }
});

test('after it the phone page follows wide moves again; before it, a wide move left it alone', () => {
  const { el, alt } = open(columnsPage(2), 'compact');
  alt(['button'], 'ArrowUp', 4); // On purpose, for one block.
  const own = el.section.layout.frames.compact;
  el.setAttribute('frame', 'wide');
  alt(['quote'], 'ArrowUp');
  match(note(el), /The phone page keeps its own order\.$/);
  deepEqual(el.section.layout.frames.compact, own);
  ok(offer(el));
  press(el);
  equal(phone(el.section), readsAs(el.section), 'the order the wide page has now, not the one before that move');
  alt(['quote'], 'ArrowDown');
  match(note(el), /The phone page follows\.$/);
  equal(phone(el.section), readsAs(el.section));
});

test('it is there after a reload, and so is the Undo of it', () => {
  const { el, alt } = open(columnsPage(3), 'compact');
  alt(['c1p'], 'ArrowUp', 2);
  const own = el.section, next = reloaded(el);
  ok(offer(next));
  press(next);
  equal(phone(next.section), readsAs(next.section));
  const last = reloaded(next, 'compact');
  equal(offer(last), null);
  ok(last.undo());
  deepEqual(last.section, own);
  ok(offer(last));
});

test('widths and heights that were set by hand stay, and no place goes to a block that comes last anyway', () => {
  const page = columnsPage(2), { places } = page.layout.frames.compact, ids = readsAs(page).split(' ');
  // The quote at the top, the first picture half as wide and four rows high.
  let row = 1;
  for (const id of ['quote', ...ids.filter((id) => !['quote', 'button'].includes(id))]) {
    const high = id === 'c0p' ? 4 : 1;
    places[id].area = [row, id === 'c0p' ? 3 : 1, row + high, id === 'c0p' ? 7 : 9];
    row += high;
  }
  delete places.button;
  const { el } = mount({ frame: 'wide' }, page);
  press(el);
  const now = el.section.layout.frames.compact.places;
  equal(phone(el.section), readsAs(page));
  for (const id of ids) {
    if (id === 'button') continue;
    const [a, b] = [places[id].area, now[id].area];
    deepEqual([b[1], b[3], b[2] - b[0]], [a[1], a[3], a[2] - a[0]], id);
  }
  equal(Object.hasOwn(now, 'button'), false);
});

test('a block with no place of its own in the middle gets one there, at full width', () => {
  const page = columnsPage(2);
  delete page.layout.frames.compact.places.c0h;
  const { el, alt } = open(page, 'compact');
  ok(phone(page).endsWith('c0h'));
  ok(offer(el));
  press(el);
  equal(phone(el.section), readsAs(page));
  const [, left, , right] = el.section.layout.frames.compact.places.c0h.area;
  deepEqual([left, right], [1, 9]);
  el.undo();
  deepEqual(el.section, page);
  alt(['quote'], 'ArrowUp');
  press(el);
  equal(phone(el.section), readsAs(page));
});

test('blocks on top of each other or beside each other on the phone come one below the other', () => {
  for (const area of [[2, 1, 3, 9], [2, 5, 3, 9]]) {
    const page = columnsPage(2), { places } = page.layout.frames.compact;
    places.quote.area = area;
    if (area[1] === 5) places.c0p.area = [2, 1, 3, 5];
    const { el } = mount({ frame: 'compact' }, page);
    ok(offer(el));
    press(el);
    equal(phone(el.section), readsAs(page));
    deepEqual(overlaps(el.section, 'compact'), []);
    el.undo();
    deepEqual(el.section, page);
  }
});

test('nothing is offered where the wide page is not read as it is drawn, or is no article', () => {
  const swapped = columnsPage(2), { places } = wide(swapped);
  [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
  const free = columnsPage(2);
  delete free.layout.article;
  const alone = columnsPage(2);
  delete alone.layout.frames.compact.places;
  for (const page of [swapped, free, alone]) {
    const compact = page.layout.frames.compact.places;
    if (compact) [compact.quote.area, compact.button.area] = [compact.button.area, compact.quote.area];
    equal(offer(mount({ frame: 'wide' }, page).el), null);
  }
});

test('uneven columns have the way back too', () => {
  const page = columnsPage(2);
  wide(page).places.c0p.area = [3, 5, 5, 13];
  wide(page).places.c0h.area = [5, 5, 6, 13];
  wide(page).places.c0t.area = [6, 5, 7, 13];
  for (const [id, top] of /** @type {const} */ ([['quote', 7], ['button', 8]])) {
    wide(page).places[id].area = [top, 5, top + 1, 21];
  }
  const { el } = mount({ frame: 'compact' }, page);
  equal(offer(el), null);
  const { places } = page.layout.frames.compact;
  [places.quote.area, places.c0p.area] = [places.c0p.area, places.quote.area];
  const own = mount({ frame: 'compact' }, page).el;
  ok(offer(own));
  press(own);
  equal(phone(own.section), readsAs(page));
});

test('the words say how it is now, one block by its places and several by their number, and what the press did', () => {
  const { el, alt } = open(columnsPage(2), 'compact');
  alt(['quote'], 'ArrowUp', 5);
  equal(offer(el).text, 'The phone page has its own order. '
    + 'Paragraph “quote” is block 3 there, and block 8 on the wide page.');
  equal(offer(el).apart, '');
  alt(['c1t'], 'ArrowUp', 3);
  equal(offer(el).text, 'The phone page has its own order. 2 blocks stand in other places than on the wide page.');
  el.setAttribute('frame', 'wide');
  press(el);
  equal(note(el), 'The phone page follows the wide page again. 2 blocks moved.');
  el.undo();
  equal(note(el), 'Undid: followed the wide page.');
  const beside = columnsPage(2), { places } = beside.layout.frames.compact;
  places.quote.area = [2, 5, 3, 9];
  places.c0p.area = [2, 1, 3, 5];
  equal(offer(mount({ frame: 'wide' }, beside).el).apart,
    'Blocks that stand beside or on top of each other on the phone will stand one below the other.');
});

test('right after a wide move that the phone page does not follow, the button stands beside the words', () => {
  const { el, alt, drag } = open(columnsPage(2), 'compact'), way = () => {
    const button = el.querySelector('[aria-label="Follow the wide page"]');
    return /** @type {any} */ (button)?.hidden === false ? button : null;
  };
  alt(['button'], 'ArrowUp', 4);
  equal(way(), null, 'not after a move on the phone page: Undo does the same');
  el.setAttribute('frame', 'wide');
  equal(way(), null);
  drag(['quote'], 0, -80);
  match(note(el), /^Moved Paragraph “quote”.*\. The phone page keeps its own order\.$/);
  const moved = el.section;
  /** @type {any} */ (way()).focus();
  dispatchFrom(/** @type {any} */ (way()).childNodes[0], 'click');
  equal(phone(el.section), readsAs(moved));
  deepEqual([note(el), way()], ['The phone page follows the wide page again. 2 blocks moved.', null]);
  ok(el.undo());
  deepEqual(el.section, moved);
  equal(way(), null);
  alt(['quote'], 'ArrowDown');
  ok(way());
  el.select(['title']);
  deepEqual([note(el), way()], ['', null], 'it goes with the words');
});
