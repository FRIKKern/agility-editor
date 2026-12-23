// A move does what the page showed and said, on the wide page and the phone, and one that changes nothing is no step.
// moves-true-random.test.mjs has the same in random orders.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { resolvePlaces } from '../canvas/frames.js';
import { onlyMoves } from '../ops/close-rows.js';
import { open } from './rows-harness.mjs';

const readsAs = (/** @type {any} */ page) => page.blocks.map((/** @type {any} */ { id }) => id).join(' ');
const drawn = (/** @type {any} */ page, /** @type {string} */ frame) => drawnOrder(page, frame).split('\0').join(' ');

test('a drop below everything: the reading order and the phone go along, and so does the next move', () => {
  for (const px of [60, 80, 120, 300]) {
    const { el, before, drag, alt, note } = open(columnsPage(2)), at = `${px} px`;
    drag(['quote'], 0, px);
    ok(readsAs(el.section).endsWith('button quote'), at);
    equal(drawn(el.section, 'compact'), readsAs(el.section), at);
    ok(drawn(el.section, 'wide').endsWith('button quote'), at);
    match(note(), /The phone page follows\.$/, at);
    el.undo();
    deepEqual(el.section, before, at);
    el.redo();
    alt(['quote'], 'ArrowUp');
    match(note(), /The phone page follows\.$/, at);
    equal(readsAs(el.section), readsAs(before));
  }
});

test('a drop in an empty row, and two blocks from different places, do the same', () => {
  const page = columnsPage(2), { wide } = page.layout.frames;
  // Two empty rows between the columns and the quote.
  wide.places.quote.area = [8, 5, 9, 21];
  wide.places.button.area = [9, 5, 10, 21];
  const gap = open(page);
  gap.drag(['button'], 0, -80);
  ok(readsAs(gap.el.section).endsWith('button quote'));
  equal(drawn(gap.el.section, 'compact'), readsAs(gap.el.section));
  const two = open(columnsPage(2));
  two.drag(['c1t', 'quote'], 0, 160);
  ok(readsAs(two.el.section).endsWith('button c1t quote'), readsAs(two.el.section));
  equal(drawn(two.el.section, 'compact'), readsAs(two.el.section));
  match(two.note(), /and 1 more block|selected blocks/);
  match(two.note(), /The phone page follows\.$/);
});

test('a phone page with its own order stays, and a reading order that already differed gets that block right', () => {
  const own = columnsPage(2);
  own.layout.compactOrder = 'separate';
  const { el, before, drag, note } = open(own);
  drag(['quote'], 0, 120);
  deepEqual(el.section.layout.frames.compact, before.layout.frames.compact);
  match(note(), /The phone page keeps its own order\.$/);
  const other = columnsPage(2);
  other.blocks.reverse();
  const free = open(other);
  free.drag(['quote'], 0, 120);
  const rest = (/** @type {any} */ page) => readsAs(page).replace(/ ?quote/, '');
  equal(rest(free.el.section), rest(free.before), 'the others keep the order they had');
  ok(readsAs(free.el.section).endsWith('quote'), 'it is read where it now stands');
});

/** The smallest page with columns: `a` and `b` beside each other. @param {boolean} [picture] whether `a` is one */
function pair(picture = false) {
  const page = columnsPage(2), { frames } = page.layout, text = (/** @type {string} */ id) =>
    ({ id, type: 'paragraph', text: id });
  page.blocks = [page.blocks[0], picture ? { ...page.blocks[1], id: 'a' } : text('a'), text('b'), text('quote'),
    text('button')];
  const at = { title: [1, 5, 3, 21], a: [3, 5, 4, 13], b: [3, 13, 4, 21], quote: [4, 5, 5, 21], button: [5, 5, 6, 21] };
  frames.wide.places = Object.fromEntries(Object.entries(at).map(([id, area]) => [id, { area }]));
  frames.compact.places = Object.fromEntries(page.blocks.map((/** @type {any} */ { id }, /** @type {number} */ i) =>
    [id, { area: [i + 1, 1, i + 2, 9] }]));
  return page;
}

test('a drop that takes the last pair apart does the same, and the next moves by key go on from there', () => {
  for (const picture of [false, true]) for (const id of ['a', 'b']) for (const px of [100, 120, 160, 300]) {
    const at = `${id} ${px} px${picture ? ', a picture' : ''}`, other = id === 'a' ? 'b' : 'a';
    const { el, before, drag, alt, note } = open(pair(picture));
    // Also when the hand slips to the side.
    drag([id], id === 'a' ? -40 : 40, px);
    deepEqual([1, 3].map((edge) => el.section.layout.frames.wide.places[id].area[edge]), [5, 21], at);
    const down = `title ${other} quote button ${id}`;
    deepEqual([readsAs(el.section), drawn(el.section, 'compact'), drawn(el.section, 'wide')], [down, down, down], at);
    match(note(), /The phone page follows\.$/, at);
    alt(['title'], 'ArrowDown');
    equal(readsAs(el.section), `${other} title quote button ${id}`, `${at}: ${note()}`);
    alt([id], 'ArrowUp');
    const last = `${other} title quote ${id} button`;
    deepEqual([readsAs(el.section), drawn(el.section, 'compact')], [last, last], `${at}: ${note()}`);
    for (let i = 0; i < 3; i += 1) el.undo();
    deepEqual(el.section, before, at);
  }
});

test('a drop that changes nothing is no step: Redo stays, one Undo takes back the move before, and it says why', () => {
  for (const free of [false, true]) for (const how of ['drag', 'lift', 'there and back', 'two']) {
    const page = columnsPage(2);
    if (free) delete page.layout.article;
    const { el, before, stored, drag, alt, press, note } = open(page), at = `${how}${free ? ', free' : ''}`;
    alt(['title'], 'ArrowRight');
    el.undo();
    const count = stored.length;
    const still = () => {
      if (how === 'drag') drag(['button'], 0, 120);
      else if (how === 'two') drag(['quote', 'button'], 0, 120);
      else {
        el.select(['button']);
        el.focusBlock('button');
        for (const key of [' ', 'ArrowDown', ...(how === 'lift' ? [] : ['ArrowUp']), ' ']) press(key);
      }
    };
    still();
    deepEqual([stored.length, el.section], [count, before], at);
    match(note(), /is already the last block/, at);
    ok(el.redo(), at);
    const moved = el.section;
    still();
    deepEqual(el.section, moved, at);
    ok(el.undo(), at);
    deepEqual(el.section, before, at);
  }
});

test('on the phone a block without a place of its own moves from where it is drawn, and the words are true', () => {
  for (const n of [1, 2]) {
    const page = columnsPage(n);
    delete page.layout.frames.compact.places.button;
    const { el, before, alt, note } = open(page, 'compact'), was = drawn(before, 'compact');
    ok(was.endsWith('quote button'));
    alt(['button'], 'ArrowUp');
    ok(drawn(el.section, 'compact').endsWith('button quote'), `${n}: ${drawn(el.section, 'compact')}`);
    const said = note();
    match(said, new RegExp(`Block ${page.blocks.length - 1} of ${page.blocks.length}\\.`));
    equal(/The wide page follows/.test(note()), drawn(el.section, 'wide') !== drawn(before, 'wide'));
    deepEqual(overlaps(el.section, 'compact'), []);
    el.undo();
    deepEqual(el.section, before);
    // The one before it goes past it on the wide page alone, and gives it no place.
    if (n === 1) {
      alt(['quote'], 'ArrowDown');
      match(note(), /“quote”, on the wide page only\.$/);
      deepEqual([drawn(el.section, 'compact'), el.section.layout.frames.compact], [was, before.layout.frames.compact]);
      el.undo();
    }
    // Dragged it does the same, and let go where it was, or further down, it is no step.
    const hand = open(page, 'compact');
    for (const px of [2, 200]) hand.drag(['button'], 0, n === 1 ? px + 200 : px);
    deepEqual([hand.el.section, hand.stored.length], [before, 1]);
    hand.drag(['button'], 0, n === 1 ? -30 : -40);
    ok(drawn(hand.el.section, 'compact').endsWith('button quote'), `${n}: ${drawn(hand.el.section, 'compact')}`);
    equal(hand.note(), said, `${n}: the same words as the key`);
    deepEqual(overlaps(hand.el.section, 'compact'), []);
    hand.el.undo();
    deepEqual(hand.el.section, before);
    // A lift that is put back gives it no place.
    const lift = open(page, 'compact');
    lift.el.select(['quote']);
    for (const key of [' ', 'ArrowDown', 'Escape']) lift.press(key);
    deepEqual(lift.el.section, before);
  }
});

test('a drag while a save is on its way says to wait, and a press alone says nothing', async () => {
  const { el, before, drag, note } = open(columnsPage(2));
  /** @type {any} */ let answer;
  el.setAttribute('contract', '0.2');
  el.accept = () => new Promise((done) => { answer = done; });
  el.apply({ op: 'patch-block', id: 'quote', set: { text: 'Mine' } }, 'Edited');
  drag(['quote'], 0, 2);
  equal(note(), '');
  drag(['quote'], 0, 120);
  equal(note(), 'Wait for the save to finish.');
  answer({ rev: '2', field_revs: {} });
  await new Promise((done) => setTimeout(done));
  deepEqual(el.section.layout, before.layout);
  drag(['quote'], 0, 120);
  answer({ rev: '3', field_revs: {} });
  await new Promise((done) => setTimeout(done));
  ok(readsAs(el.section).endsWith('button quote'));
});

test('in one column a block goes past a long text at its middle, and the box stands where it lands', () => {
  const page = columnsPage(1), { places } = page.layout.frames.wide;
  // Title, picture, heading, a text of 20 rows, and the rest.
  let row = 1;
  for (const { id } of page.blocks) {
    const high = id === 'c0t' ? 20 : 1;
    places[id].area = [row, 5, row + high, 21];
    row += high;
  }
  // The hand starts at 200 px. The text stands from 120 to 910.
  for (const [px, past] of /** @type {const} */ ([[60, false], [310, false], [320, true], [640, true]])) {
    const { el, drag, box } = open(structuredClone(page));
    drag(['c0h'], 0, px);
    equal(readsAs(el.section), past ? 'title c0p c0t c0h quote button' : 'title c0p c0h c0t quote button', `${px} px`);
    const [top, , bottom] = resolvePlaces(el.section, 'wide').c0h.area;
    deepEqual(box(), [(top - 1) * 40, (bottom - top) * 40 - 10], `${px} px: the box`);
  }
  const up = open(structuredClone(page));
  up.drag(['quote'], 0, 320);
  equal(readsAs(up.el.section), readsAs(up.before));
  up.drag(['quote'], 0, 310);
  equal(readsAs(up.el.section), 'title c0p c0h quote c0t button');
});

test('two steps for one block count from where the first left it', () => {
  const page = columnsPage(2), step = (/** @type {number[]} */ area) =>
    ({ op: 'place', section: 's', frame: 'wide', id: 'quote', area });
  const [away, back] = [step([9, 5, 10, 21]), step([6, 5, 7, 21])];
  deepEqual(onlyMoves(page, [away, back]), [away, back]);
  deepEqual(onlyMoves(page, [back, away, away]), [away]);
});
