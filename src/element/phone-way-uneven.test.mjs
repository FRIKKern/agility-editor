// The way back on uneven columns, and where the wide page is read in another order than it stands: a move takes the
// reading order along, and a phone page with its own order has a way back or a reason, never neither.
// SEEDS=<count> runs more random days, SEED=<n> one alone.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { wayBack as offer } from './embed-harness.mjs';
import { open } from './rows-harness.mjs';

const readsAs = (/** @type {any} */ page) => page.blocks.map((/** @type {any} */ { id }) => id).join(' ');
const phone = (/** @type {any} */ page) => drawnOrder(page, 'compact').split('\0').join(' ');
const wide = (/** @type {any} */ page) => page.layout.frames.wide;
const press = (/** @type {any} */ el) => { offer(el)?.follow?.(); };
const note = (/** @type {any} */ el) => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '';

/** Two columns, the first picture two rows high. */
function uneven() {
  const page = columnsPage(2), { places } = wide(page);
  places.c0p.area = [3, 5, 5, 13];
  places.c0h.area = [5, 5, 6, 13];
  places.c0t.area = [6, 5, 7, 13];
  places.quote.area = [7, 5, 8, 21];
  places.button.area = [8, 5, 9, 21];
  return page;
}
const agrees = (/** @type {any} */ page) => phone(page) === readsAs(page);

test('on uneven columns a block that goes past another is read there, and the phone page follows', () => {
  for (const how of ['drag', 'key', 'lift']) {
    const { el, drag, alt, press: hit } = open(how === 'key' ? columnsPage(2) : uneven());
    if (how === 'key') alt(['c1h'], 'ArrowRight');
    const before = el.section;
    if (how === 'drag') drag(['quote'], 0, 80);
    else if (how === 'key') alt(['quote'], 'ArrowDown');
    else {
      el.focusBlock('quote');
      for (const key of [' ', 'ArrowDown', 'ArrowDown', ' ']) hit(key);
    }
    ok(readsAs(el.section).endsWith('button quote'), `${how}: ${readsAs(el.section)}`);
    ok(agrees(el.section), how);
    if (how !== 'lift') match(note(el), /The phone page follows\.$/, how);
    ok(el.undo());
    deepEqual(el.section, before, how);
  }
});

test('the way back stays when the columns get uneven and a block below them goes past another', () => {
  const { el, alt, drag, press: hit } = open(columnsPage(2), 'compact');
  alt(['c0h'], 'ArrowUp');
  el.setAttribute('frame', 'wide');
  el.focusBlock('c0p');
  hit('ArrowLeft', true);
  ok(offer(el)?.follow);
  drag(['quote'], 0, 80);
  ok(readsAs(el.section).endsWith('button quote'));
  match(note(el), /The phone page keeps its own order\.$/);
  press(el);
  ok(agrees(el.section));
});

test('where the wide page is read in another order than it stands, the words say why, and what helps', () => {
  const page = uneven(), { places } = wide(page);
  [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
  const { compact } = page.layout.frames;
  [compact.places.c0p.area, compact.places.c0h.area] = [compact.places.c0h.area, compact.places.c0p.area];
  const { el, drag, alt } = open(page), why = 'It can’t follow the wide page now: Paragraph “quote” is read in another '
    + 'place than it stands there. Move it on the wide page, even one step to the side, and it can.';
  equal(offer(el)?.text, `The phone page has its own order. ${why}`);
  equal(offer(el)?.follow, undefined);
  drag(['c1t'], 0, -40);
  drag(['title'], 40, 0);
  equal(offer(el)?.follow, undefined);
  alt(['quote'], 'ArrowRight');
  ok(offer(el)?.follow, `${readsAs(el.section)}: ${note(el)}`);
  press(el);
  ok(agrees(el.section));
});

test('a press that the host refuses says why, and the way back is still there', async () => {
  const { el, alt } = open(columnsPage(2), 'compact');
  alt(['button'], 'ArrowUp', 3);
  el.setAttribute('frame', 'wide');
  alt(['quote'], 'ArrowUp');
  el.accept = async () => { throw new Error('This page is locked.'); };
  offer(el)?.follow(true);
  await new Promise((done) => setTimeout(done));
  equal(note(el), 'This page is locked.');
  ok(offer(el)?.follow);
});

/** Numbers from 0 to 1, the same for the same seed. @param {number} seed */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('in random orders a phone page with its own order has a way back or a reason, never neither', () => {
  const one = process.env.SEED, count = Number(process.env.SEEDS ?? 60), sum = { ways: 0, reasons: 0, steps: 0 };
  for (let seed = one ? Number(one) : 1; seed <= (one ? Number(one) : count); seed += 1) {
    const next = random(seed), pick = (/** @type {any[]} */ list) => list[Math.floor(next() * list.length)];
    const { el, drag, alt, press: hit } = open(pick([uneven(), columnsPage(2), columnsPage(3)]), 'compact');
    /** @type {any[]} */ const did = [];
    for (let i = 0; i < 9; i += 1) {
      const id = pick(el.section.blocks).id, how = i ? pick(['drag', 'drag', 'alt', 'size', 'phone']) : 'phone';
      const key = pick(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']), y = pick([-120, -80, -40, 40, 80, 120]);
      did.push([how, id, key, y]);
      el.setAttribute('frame', how === 'phone' ? 'compact' : 'wide');
      if (how === 'drag') drag([id], pick([0, 0, 40]), y);
      else if (how === 'size') { el.focusBlock(id); hit(key, true); } else alt([id], key, 1 + Math.floor(next() * 3));
      const page = el.section, now = offer(el), at = `SEED=${seed} ${JSON.stringify(did)}\n${note(el)}`;
      sum.steps += 1;
      if (now?.follow) sum.ways += 1; else if (now) sum.reasons += 1;
      ok(agrees(page) || now, `neither: ${at}\n${readsAs(page)}\n${phone(page)}`);
      if (now && !now.follow) match(now.text, /on the wide page, even one step to the side, and it can\.$/);
      if (!now?.follow) continue;
      press(el);
      ok(agrees(el.section), at);
      el.undo();
      deepEqual(el.section, page, at);
    }
  }
  if (!one) ok(sum.ways > count * 2 && sum.steps === count * 9, JSON.stringify(sum));
});
