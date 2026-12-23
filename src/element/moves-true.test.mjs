// A move does what the page showed and said, on the wide page and the phone, and one that changes nothing is no step.
// SEEDS=<count> runs more random days, SEED=<n> one alone.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { resolvePlaces } from '../canvas/frames.js';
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

test('a phone page with an order of its own stays, and so does a reading order that already differed', () => {
  const own = columnsPage(2);
  own.layout.compactOrder = 'separate';
  const { el, before, drag, note } = open(own);
  drag(['quote'], 0, 120);
  deepEqual(el.section.layout.frames.compact, before.layout.frames.compact);
  match(note(), /The phone page stays as it was\.$/);
  const other = columnsPage(2);
  other.blocks.reverse();
  const free = open(other);
  free.drag(['quote'], 0, 120);
  equal(readsAs(free.el.section), readsAs(free.before));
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
    match(note(), new RegExp(`Block ${page.blocks.length - 1} of ${page.blocks.length}\\.`));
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

/** Numbers from 0 to 1, the same for the same seed. @param {number} seed */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** @type {Record<string, (page: any) => void>} */
const KINDS = {
  plain() {}, derived({ layout }) { delete layout.frames.compact.places; delete layout.frames.compact.pin; },
  none({ layout }) { delete layout.frames.compact; }, separate({ layout }) { layout.compactOrder = 'separate'; },
  partial({ layout }) { for (const id of ['quote', 'button']) delete layout.frames.compact.places[id]; },
  gaps({ layout }) { for (const id of ['quote', 'button']) {
    const [a, b, c, d] = layout.frames.wide.places[id].area;
    layout.frames.wide.places[id].area = [a + 2, b, c + 2, d];
  } },
  free({ layout }) { delete layout.article; },
};

test('in random orders a move is what it says, a step changes the page, and Undo and Redo are exact', () => {
  const one = process.env.SEED, count = Number(process.env.SEEDS ?? 25), sum = { steps: 0, still: 0, follows: 0 };
  for (let seed = one ? Number(one) : 1; seed <= (one ? Number(one) : count); seed += 1) for (const kind in KINDS) {
    const next = random(seed), pick = (/** @type {any[]} */ list) => list[Math.floor(next() * list.length)];
    const page = columnsPage(1 + Math.floor(next() * 4), pick(['columns', 'rows']));
    KINDS[kind](page);
    let frame = pick(['wide', 'wide', 'compact']);
    const { el, stored, drag, alt, press, note } = open(page, frame);
    const words = new Map(page.blocks.map((/** @type {any} */ b) => [b.id, b]));
    /** @type {any[]} */ const did = [];
    for (let i = 0; i < 6; i += 1) {
      if (next() < 0.2) el.setAttribute('frame', frame = frame === 'wide' ? 'compact' : 'wide');
      const before = el.section, was = stored.length, ids = before.blocks.map(({ id }) => id);
      const from = Math.floor(next() * ids.length);
      const chosen = next() < 0.7 ? [ids[from]]
        : next() < 0.5 ? ids.slice(from, from + 2) : [...new Set([ids[from], pick(ids)])];
      const how = pick(['alt', 'drag', 'drag', 'lift']);
      if (how === 'alt') {
        const key = pick(['ArrowUp', 'ArrowDown', 'ArrowLeft']);
        did.push([frame, how, chosen, key]);
        alt(chosen, key);
      } else if (how === 'drag') {
        const [x, y] = [pick([0, 0, 0, 80, -120]), (Math.floor(next() * 25) - 12) * 20];
        did.push([frame, how, chosen, x, y]);
        drag(chosen, x, y);
      } else {
        const keys = Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(['ArrowUp', 'ArrowDown']));
        did.push([frame, how, chosen, ...keys]);
        el.focusBlock(chosen[0]);
        el.select(chosen);
        for (const key of [' ', ...keys, ' ']) press(key);
      }
      const after = el.section, at = `SEED=${seed} ${kind}: ${JSON.stringify(did)}\n${note()}`;
      const same = JSON.stringify(after.layout) === JSON.stringify(before.layout) && readsAs(after) === readsAs(before);
      equal(stored.length - was, same ? 0 : 1, `a step is a change, and one: ${at}`);
      deepEqual(new Map(after.blocks.map((b) => [b.id, b])), words, at);
      if (same) { sum.still += 1; continue; }
      sum.steps += 1;
      const other = frame === 'wide' ? 'compact' : 'wide', name = frame === 'wide' ? 'phone' : 'wide';
      const turned = drawnOrder(before, other) !== drawnOrder(after, other);
      if (note().includes(`The ${name} page follows.`)) { sum.follows += 1; ok(turned, `it follows: ${at}`); }
      if (note().includes(`The ${name} page stays`)) ok(!turned, `it stays: ${at}`);
      const block = / Block (\d+) of/.exec(note())?.[1];
      if (block && chosen.length === 1) {
        equal(drawnOrder(after, frame).split('\0')[Number(block) - 1], chosen[0], `where it says: ${at}`);
      }
      if (kind !== 'free') {
        const lay = new Set(overlaps(before, frame));
        deepEqual(overlaps(after, frame).filter((pair) => !lay.has(pair)), [], `nothing new is covered: ${at}`);
        // A phone page that shows the reading order, on a page that follows, goes on doing so.
        if (kind !== 'partial' && how !== 'lift' && frame === 'wide' && before.layout.compactOrder === 'article'
          && drawn(before, 'compact') === readsAs(before)) {
          equal(drawn(after, 'compact'), readsAs(after), `the phone goes along: ${at}`);
        }
      }
      ok(el.undo(), at);
      deepEqual(el.section, before, `Undo: ${at}`);
      ok(el.redo(), at);
      deepEqual(el.section, after, `Redo: ${at}`);
    }
  }
  // Else it proves nothing.
  if (!one) ok(sum.steps > count * 8 && sum.still > count && sum.follows > count, JSON.stringify(sum));
});
