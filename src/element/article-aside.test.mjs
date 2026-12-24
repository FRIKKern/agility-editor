// A text that stands aside in an article is no wall: the others go past it, by hand and by Alt and an arrow, just as
// they do when it stands in the column. It keeps its place sideways. The page itself is as before: what follows on the
// phone, and which keys choose.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { articleFlow, reorderArticle, stepArticle } from '../canvas/article-flow.js';
import { compactOrder, growCompact } from '../canvas/article-order.js';
import { atEdge } from '../canvas/step-edge.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { applyEditorOp } from './proof.js';
import { runSteps } from '../ops/run-steps.js';

/** @typedef {import('../model/types.js').Section} Section */
/** Six blocks in one column. `aside`: how many columns each of these stands to the side.
 * @param {Record<string, number>} [aside] */
function article(aside = {}) {
  let section = startPage();
  for (const type of ['paragraph', 'quote']) {
    const plan = instantiateTemplate(type, { section, doc: {}, schema: { type: 'page', fields: [] } });
    for (const op of insertionOps(section, plan, 'p1')) section = applyEditorOp(section, op, true).section;
  }
  for (const [id, cols] of Object.entries(aside)) {
    const { area } = section.layout.frames.wide.places[id];
    area[1] += cols;
    area[3] += cols;
  }
  return section;
}
const quote = 'quote-block-1', order = ['h1', 'p1', quote, 'paragraph-block-1', 'img', 'a1'];
/** @param {any} el @param {string} id @returns {any} */
const blockOf = (el, id) => el.querySelector(`[data-block-id="${id}"]`);
const idsOf = (/** @type {Section} */ page) => page.blocks.map(({ id }) => id);

/** `page` is `straight` with the same blocks aside, and no more. @param {Section} page @param {Section} straight
 * @param {Record<string, number>} aside @param {string} why */
function same(page, straight, aside, why) {
  const { frames } = straight.layout, want = structuredClone(frames);
  for (const [id, cols] of Object.entries(aside)) {
    const { area } = want.wide.places[id];
    area[1] += cols;
    area[3] += cols;
  }
  deepEqual(idsOf(page), idsOf(straight), why);
  deepEqual(page.layout.frames, want, why);
}

/** One or two aside, to either side, each in every place. */
const ASIDES = [...order.flatMap((id) => [{ [id]: 3 }, { [id]: -3 }]), { h1: 3, a1: -3 }, { p1: 3, [quote]: 3 },
  { [quote]: -4, img: 4 }];
const CHOSEN = [...order.map((id) => [id]), ['p1', quote], ['h1', 'img'], [quote, 'a1']];

for (const frame of ['wide', 'compact']) {
  test(`${frame}: Alt and an arrow do the same with a text aside as without, in one Undo`, () => {
    /** @type {Map<string, any>} */ const known = new Map();
    for (const aside of ASIDES) for (const ids of CHOSEN) for (const key of ['ArrowUp', 'ArrowDown']) {
      const why = `${JSON.stringify(aside)} ${ids} ${key}`;
      const press = (/** @type {Record<string, number>} */ each) => {
        const { el, details } = mount({ frame }, article(each));
        const before = el.section, block = () => blockOf(el, ids[0]);
        el.select(ids);
        block().focus();
        ok(dispatchFrom(block(), 'keydown', { key, altKey: true }).defaultPrevented);
        dispatchFrom(block(), 'keyup', { key: 'Alt', altKey: false });
        deepEqual(details('error'), [], why);
        const after = el.section, steps = details('ops').length;
        const note = el.querySelector('[data-slot="agility-key-note"]');
        equal(steps, idsOf(after).join() === order.join() ? 0 : 1, why);
        deepEqual(el.selected, ids, why);
        if (steps) {
          ok(el.undo(), why);
          deepEqual(el.section, before, why);
          equal(el.undo(), false, why);
        }
        return { after, note: note?.textContent };
      };
      // The same page with nothing aside is asked once.
      const page = press(aside), straight = known.get(`${ids} ${key}`) ?? press({});
      known.set(`${ids} ${key}`, straight);
      same(page.after, straight.after, aside, why);
      equal(page.note, straight.note, why);
      const step = key === 'ArrowUp' ? -1 : 1;
      equal(atEdge(article(aside), frame, ids, step), atEdge(article(), frame, ids, step), `${why}: dimmed at the end`);
    }
  });

  test(`${frame}: a drop in any place does the same too`, () => {
    for (const aside of ASIDES) for (const ids of CHOSEN) for (const to of order.keys()) {
      const [page, straight] = [aside, {}].map((each) => {
        const from = article(each);
        return runSteps(from, /** @type {any} */ (reorderArticle(from, ids, to, frame)));
      });
      same(page, straight, aside, `${JSON.stringify(aside)} ${ids} to ${to}`);
    }
  });
}

/** Carries `ids` by `id` from `from` to `to` px down the page, as with a mouse. The blocks are drawn 100 px high.
 * @param {Record<string, number>} aside @param {string[]} ids @param {string} id @param {number} to its new place */
function carry(aside, ids, id, to) {
  const { el, doc, details } = mount({ frame: 'wide' }, article(aside)), before = el.section;
  const block = (/** @type {string} */ one) => blockOf(el, one);
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  doc.defaultView.getComputedStyle = () => ({ gridTemplateColumns: '30px '.repeat(24),
    gridTemplateRows: '30px '.repeat(12), borderLeftWidth: '0px', borderTopWidth: '0px' });
  /** @type {number | null} */ let held = null;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 600 }),
    setPointerCapture: (/** @type {number} */ n) => { held = n; },
    hasPointerCapture: (/** @type {number} */ n) => held === n, releasePointerCapture: () => { held = null; } });
  for (const [n, one] of order.entries()) {
    const left = 120 + 30 * (aside[one] ?? 0);
    block(one).getBoundingClientRect = () => ({ left, top: n * 100, width: 480, height: 100, right: left + 480,
      bottom: n * 100 + 100 });
  }
  el.select(ids);
  const y = order.indexOf(id) * 100 + 50, end = to * 100 + 50;
  const point = (/** @type {string} */ type, /** @type {number} */ clientY) => dispatchFrom(type === 'pointerdown'
    ? block(id) : canvas, type, { isPrimary: true, button: 0, pointerId: 7, clientX: 300, clientY });
  point('pointerdown', y);
  for (const part of [0.2, 0.6, 1]) point('pointermove', y + (end - y) * part);
  point('pointerup', end);
  deepEqual(details('error'), []);
  return { el, before };
}

/** @type {[Record<string, number>, string[], string, number, string[]][]} */ const CARRIED = [
  [{ p1: 3 }, ['img'], 'img', 1, ['h1', 'img', 'p1', quote, 'paragraph-block-1', 'a1']],
  [{ p1: -3 }, ['img'], 'img', 0, ['img', 'h1', 'p1', quote, 'paragraph-block-1', 'a1']],
  [{ [quote]: 3, img: -3 }, ['h1'], 'h1', 5, ['p1', quote, 'paragraph-block-1', 'img', 'a1', 'h1']],
  [{ [quote]: 3 }, ['h1', 'p1'], 'p1', 3, [quote, 'paragraph-block-1', 'h1', 'p1', 'img', 'a1']],
  [{ h1: 3 }, ['a1'], 'a1', 0, ['a1', 'h1', 'p1', quote, 'paragraph-block-1', 'img']]];
for (const [aside, ids, id, to, want] of CARRIED) {
  test(`${ids} carried past ${Object.keys(aside)}, which stands aside, in one Undo`, () => {
    const { el, before } = carry(aside, ids, id, to);
    deepEqual(idsOf(el.section), want);
    for (const one of order) {
      const [now, was] = [el.section, before].map((page) => page.layout.frames.wide.places[one].area);
      deepEqual([now[1], now[3], now[2] - now[0]], [was[1], was[3], was[2] - was[0]], `${one} keeps its columns`);
    }
    ok(el.undo());
    deepEqual(el.section, before);
    equal(el.undo(), false);
  });
}

test('the page itself is as before: no order to follow, no mark, no more rows for the phone', () => {
  const page = article({ p1: 3 });
  equal(compactOrder(page), null);
  const { area } = page.layout.frames.compact.places?.p1 ?? { area: [4, 1, 6, 9] };
  equal(growCompact(page, [{ op: 'place', frame: 'compact', id: 'p1', area: [area[0], 1, area[2] + 1, 9] }]), null);
  const { el } = mount({ frame: 'wide' }, page);
  equal(el.querySelector('[data-slot="agility-canvas"]').getAttribute('data-article-flow'), null);
});

test('Shift and an arrow choose as before: from the one aside, and not from the others', () => {
  for (const [id, chosen] of /** @type {const} */ ([['p1', ['p1', quote]], ['img', ['img']]])) {
    const { el } = mount({ frame: 'wide' }, article({ p1: 3 }));
    el.select([id]);
    blockOf(el, id).focus();
    dispatchFrom(blockOf(el, id), 'keydown', { key: 'ArrowDown', shiftKey: true });
    deepEqual(el.selected, chosen);
  }
});

test('columns, a grid and a block in the margin keep the grid', () => {
  /** @type {[string, (areas: Record<string, { area: number[] }>, page: Section) => void][]} */ const pages = [
    ['two side by side', (at) => { at.p1.area = [4, 5, 6, 13]; at[quote].area = [4, 13, 6, 21]; }],
    ['one in the margin', (at) => { at.p1.area = [4, 21, 6, 25]; }],
    ['wider than the column', (at) => { at.p1.area = [4, 1, 6, 25]; }],
    ['in another order', (at) => { [at.p1.area, at[quote].area] = [at[quote].area, at.p1.area]; }],
    ['pinned', (_, page) => { Object.assign(page.layout.frames.wide, { pin: true }); }],
    ['not an article', (_, page) => { page.layout.article = false; }]];
  for (const [what, make] of pages) {
    const page = article({ a1: 3 });
    make(/** @type {any} */ (page.layout.frames.wide.places), page);
    for (const id of order) {
      equal(articleFlow(page, 'wide', [id]), false, `${what}: ${id}`);
      deepEqual(stepArticle(page, [id], 1), [], what);
    }
  }
});
