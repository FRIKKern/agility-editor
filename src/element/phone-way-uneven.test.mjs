// The way back on uneven columns, and where the wide page is read in another order than it stands: a move takes the
// reading order along, and the press puts it right together with the phone page.
// SEEDS=<count> runs more random days, SEED=<n> one alone.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { resolvePlaces } from '../canvas/frames.js';
import { heldTogether, readCells, readsDown } from '../canvas/read-down.js';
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

/** The reading order is what is drawn on the wide page, from the top down in each column. */
const right = (/** @type {any} */ page) => readsDown(readCells(page) ?? [], () => heldTogether(page));
/** The pairs that lie on each other, with the one on top last: without a layer of their own, the one read last.
 * @param {any} page */
const onTop = (page) => ['wide', 'compact'].flatMap((frame) => {
  const places = resolvePlaces(page, frame), ids = page.blocks.map((/** @type {any} */ { id }) => id);
  return overlaps(page, frame).map((pair) => {
    const [a, b] = pair.split(' on '), [za, zb] = [a, b].map((id) => places[id].z ?? 0);
    return za > zb || (za === zb && ids.indexOf(a) > ids.indexOf(b)) ? `${b} < ${a}` : `${a} < ${b}`;
  });
}).sort();

test('a page that is read in another order than it stands: one press puts that and the phone page right', () => {
  /** @type {[string, () => any, string][]} */ const PAGES = [
    ['uneven', () => {
      const page = uneven(), { places } = wide(page);
      [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
      return page;
    }, 'Paragraph “quote” in another place than you see it'],
    ['a middle column', () => {
      const page = columnsPage(3), at = page.blocks.findIndex((/** @type {any} */ { id }) => id === 'c1h');
      page.blocks.splice(at - 1, 0, ...page.blocks.splice(at, 1));
      return page;
    }, 'Heading “c1h” in another place than you see it'],
    ['several', () => {
      const page = columnsPage(2), { places } = wide(page);
      [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
      [places.c0p.area, places.c0t.area] = [places.c0t.area, places.c0p.area];
      return page;
    }, 'blocks in other places than you see them'],
  ];
  for (const [name, make, says] of PAGES) for (const frame of ['wide', 'compact']) {
    const page = make(), { places } = page.layout.frames.compact;
    [places.title.area, places.quote.area] = [places.quote.area, places.title.area];
    const { el } = open(page, frame), before = el.section, at = `${name}, ${frame}`;
    equal(right(before), false, at);
    const { text } = offer(el) ?? { text: '' };
    ok(text.startsWith('The phone page has its own order. Email also has ') && text.includes(says), `${at}: ${text}`);
    ok(text.endsWith(' on the wide page. This puts both right.'), at);
    press(el);
    ok(agrees(el.section) && right(el.section), at);
    deepEqual(wide(el.section), wide(before), `${at}: the wide page looks the same`);
    equal(note(el), 'The phone page and Email follow the wide page again.');
    ok(el.undo());
    deepEqual(el.section, before, at);
    ok(!el.undo(), `${at}: one step`);
  }
});

test('it is quiet only when the phone page already shows the order put right, not any order down the columns', () => {
  const page = columnsPage(2), { places } = wide(page);
  [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
  const stand = (/** @type {string} */ order) => order.split(' ').forEach((id, i) => {
    page.layout.frames.compact.places[id].area = [i + 1, 1, i + 2, 9];
  });
  stand('title c0p c0h c0t c1p c1h c1t button quote');
  equal(offer(open(page).el), null);
  stand('title c1p c1h c1t c0p c0h c0t button quote');
  const { el } = open(page);
  ok(offer(el));
  press(el);
  ok(agrees(el.section) && right(el.section));
});

/** Words that lie on a picture, on the wide page or on the phone. @param {string} frame */
function onPicture(frame) {
  const page = columnsPage(2), at = (/** @type {string} */ id) =>
    page.blocks.findIndex((/** @type {any} */ b) => b.id === id);
  page.blocks[at('quote')] = { id: 'pic', type: 'figure', src: '/media/start-shape.png', alt: 'pic' };
  page.blocks[at('button')] = { id: 'words', type: 'paragraph', text: 'words' };
  for (const each of ['wide', 'compact']) {
    const { places } = page.layout.frames[each];
    [places.pic, places.words] = [places.quote, places.button];
    delete places.quote;
    delete places.button;
    const [top, left, , last] = places.pic.area;
    if (each !== frame) continue;
    places.pic.area = [top, left, top + 4, last];
    places.words.area = [top + 1, left, top + 3, last];
  }
  return page;
}

test('of blocks that lie on each other the same one stays on top, by key, by hand, with Space and by the press', () => {
  for (const on of ['wide', 'compact']) for (const id of ['pic', 'words']) {
    for (const how of ['drag', 'up', 'key', 'side', 'space']) {
      const { el, drag, alt, press: hit } = open(onPicture(on)), before = el.section, at = `${on} ${id} ${how}`;
      if (how === 'drag') drag([id], 0, 80);
      else if (how === 'up') drag([id], 0, -40);
      else if (how === 'key') alt([id], 'ArrowDown', 2);
      else if (how === 'side') alt([id], 'ArrowRight');
      else {
        el.focusBlock(id);
        for (const key of [' ', 'ArrowDown', 'ArrowDown', ' ']) hit(key);
      }
      const was = onTop(before), now = onTop(el.section);
      for (const pair of now) {
        const other = pair.split(' < ').reverse().join(' < ');
        ok(!was.includes(other), `${at}: ${pair}`);
      }
    }
  }
  // The press, with another block read in the wrong place too.
  const page = onPicture('wide');
  page.blocks.push(...page.blocks.splice(0, 1));
  const { places } = page.layout.frames.compact;
  [places.c0p.area, places.c0h.area] = [places.c0h.area, places.c0p.area];
  const { el } = open(page), before = el.section;
  match(offer(el)?.text ?? '', /^The phone page has its own order\. Email also has Heading “title” in another place/);
  press(el);
  deepEqual(onTop(el.section).filter((pair) => /pic|words/.test(pair)), ['pic < words']);
  deepEqual(wide(el.section), wide(before));
  ok(agrees(el.section) && right(el.section));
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

test('in random orders a phone page with its own order always has the button, and it puts all right', () => {
  const one = process.env.SEED, count = Number(process.env.SEEDS ?? 60), sum = { ways: 0, both: 0, steps: 0 };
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
      ok(agrees(page) || now, `no button: ${at}\n${readsAs(page)}\n${phone(page)}`);
      if (!now) continue;
      sum.ways += 1;
      if (/Email also has/.test(now.text)) sum.both += 1;
      press(el);
      ok(agrees(el.section) && right(el.section), at);
      deepEqual(wide(el.section), wide(page), at);
      el.undo();
      deepEqual(el.section, page, at);
    }
  }
  if (!one) ok(sum.ways > count * 2 && sum.steps === count * 9, JSON.stringify(sum));
});
