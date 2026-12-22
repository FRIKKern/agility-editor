// Every move on pages with two and three columns: past whole rows, never on top of anything, and back again.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { applyMoveBlock } from '../ops/move-block.js';
import { applyOp } from '../ops/place.js';
import { columnsPage as columns, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from './article-order.js';
import { placed } from './drop-shown.js';
import { resolvePlaces } from './frames.js';
import { dropRows, stepRows } from './row-flow.js';

const run = (/** @type {any} */ page, /** @type {any[]} */ ops) => ops.reduce((now, op) =>
  (op.op === 'move-block' ? applyMoveBlock : applyOp)(now, op).section, page);
const order = (/** @type {any} */ page, frame = 'wide') => drawnOrder(page, frame).split('\0').join(' ');
const read = (/** @type {any} */ page) => page.blocks.map((/** @type {any} */ { id }) => id).join(' ');
const areas = (/** @type {any} */ page, frame = 'wide') => Object.fromEntries(
  Object.entries(resolvePlaces(page, frame)).map(([id, { area }]) => [id, area.join()]));
const step = (/** @type {any} */ page, /** @type {string | string[]} */ ids, /** @type {number} */ by,
  frame = 'wide') =>
  run(page, stepRows(page, [ids].flat(), by, frame).ops);

test('nothing ever lies on anything: every block, both ways, 1, 2 and 7 presses, two and three columns', () => {
  for (const n of [2, 3]) for (const how of ['columns', 'rows']) for (const frame of ['wide', 'compact']) {
    const start = columns(n, how);
    for (const { id } of start.blocks) for (const by of [-1, 1]) for (const presses of [1, 2, 7]) {
      let page = start;
      for (let i = 0; i < presses; i++) {
        const did = stepRows(page, [id], by, frame);
        ok(did, `${n} ${how} ${frame} ${id} ${by}, press ${i + 1}`);
        page = run(page, did.ops);
        for (const each of ['wide', 'compact']) deepEqual(overlaps(page, each), [], `${n} ${frame} ${id} ${by} ${i}`);
      }
      equal(page.blocks.length, start.blocks.length);
      if (frame === 'compact') deepEqual(areas(page), areas(start), 'the phone moves alone');
    }
  }
});

test('a block outside goes past the whole of the columns, on the wide page and the phone, and back', () => {
  const start = columns(3), up = step(start, 'quote', -1);
  equal(order(up), 'title quote c0p c1p c2p c0h c1h c2h c0t c1t c2t button');
  equal(read(up), 'title quote c0p c0h c0t c1p c1h c1t c2p c2h c2t button');
  equal(order(up, 'compact'), read(up), 'the phone follows');
  deepEqual([areas(up).quote, areas(up).c0p, areas(up).c2t, areas(up).button],
    ['3,5,4,21', '4,5,5,11', '6,17,7,23', '7,5,8,21']);
  deepEqual(step(up, 'quote', 1), start);
  equal(order(step(up, 'quote', -1)).startsWith('quote title'), true);
  deepEqual(stepRows(step(up, 'quote', -1), ['quote'], -1, 'wide'), { ops: [] }, 'nothing above it');
});

test('several chosen blocks go as one, past the row', () => {
  const start = columns(2), up = step(start, ['quote', 'button'], -1);
  equal(order(up), 'title quote button c0p c1p c0h c1h c0t c1t');
  const all = start.blocks.filter(({ id }) => id[0] === 'c').map(({ id }) => id);
  equal(order(step(start, all, 1)), 'title quote c0p c1p c0h c1h c0t c1t button', 'the columns themselves');
  equal(stepRows(start, ['c0p', 'c0h'], 1, 'wide'), null, 'a part of a row is not a place');
});

test('inside a row a block changes place in its own column, and then leaves with its ordinary width', () => {
  const start = columns(3), up = step(start, 'c1t', -1);
  deepEqual([areas(up).c1t, areas(up).c1h], ['4,11,5,17', '5,11,6,17']);
  equal(read(up), 'title c0p c0h c0t c1p c1t c1h c2p c2h c2t quote button');
  equal(order(up, 'compact'), read(up));
  const top = step(up, 'c1t', -1), did = stepRows(top, ['c1t'], -1, 'wide'), out = run(top, did.ops);
  equal(did.left, true);
  equal(areas(out).c1t, '3,5,4,21');
  deepEqual([areas(out).c1p, areas(out).c0p, areas(out).c1h], ['5,11,6,17', '4,5,5,11', '6,11,7,17']);
  equal(read(out), 'title c1t c0p c0h c0t c1p c1h c2p c2h c2t quote button');
  equal(order(step(out, 'c1t', 1)), 'title c0p c2p c0h c1p c2h c0t c1h c2t c1t quote button', 'and past it all');
});

test('a column that is left empty closes: the rest share the row, and one alone gets the ordinary width', () => {
  const pictures = (/** @type {number} */ n) => {
    const page = columns(n);
    page.blocks = page.blocks.filter(({ id }) => !/[ht]$/.test(id.slice(2)) || id[0] !== 'c');
    for (const { places } of Object.values(page.layout.frames)) for (const id of Object.keys(places))
      if (!page.blocks.some((b) => b.id === id)) delete places[id];
    return page;
  };
  const three = pictures(3), out = step(three, 'c1p', -1), now = areas(out);
  deepEqual([now.c1p, now.c0p, now.c2p], ['3,5,4,21', '4,5,5,14', '4,14,5,23']);
  const two = step(out, 'c0p', 1), last = areas(two);
  deepEqual([last.c2p, last.c0p, last.c1p], ['4,5,5,21', '5,5,6,21', '3,5,4,21']);
  deepEqual([overlaps(two, 'wide'), overlaps(two, 'compact')], [[], []]);
});

test('on the phone a block goes past the next one, and the wide page stays', () => {
  const start = columns(3), up = step(start, 'quote', -1, 'compact');
  equal(order(up, 'compact'), 'title c0p c0h c0t c1p c1h c1t c2p c2h quote c2t button');
  deepEqual([areas(up), read(up)], [areas(start), read(start)]);
  const again = step(up, 'quote', -1);
  equal(order(again, 'compact'), order(up, 'compact'), 'a phone with an order of its own does not follow');
  equal(order(again), order(step(start, 'quote', -1)));
});

test('a drop on another block goes past its row; a free place, uneven rows and pages without columns are left', () => {
  const start = columns(3), on = (/** @type {number[]} */ target, /** @type {number} */ top) =>
    dropRows(start, ['quote'], /** @type {any} */ (target), top, 'wide');
  equal(order(run(start, on([4, 5, 5, 21], 3.4).ops)), order(step(start, 'quote', -1)), 'over the upper half');
  deepEqual(on([5, 5, 6, 21], 5.2), { ops: [] }, 'over the lower half it stays below');
  equal(on([6, 5, 7, 21], 6), null, 'nothing is covered');
  const free = columns(2);
  free.layout.frames.wide.places.c1p.area = [3, 13, 5, 21];
  free.layout.frames.wide.places.c1h.area = [5, 13, 6, 21];
  free.layout.frames.wide.places.c1t.area = [6, 13, 7, 21];
  equal(stepRows(free, ['quote'], -1, 'wide'), null, 'uneven rows');
  const loose = columns(2);
  delete loose.layout.article;
  equal(stepRows(loose, ['quote'], -1, 'wide'), null, 'a page that is no article');
  const plain = columns(2);
  plain.blocks = plain.blocks.filter(({ id }) => id[0] !== 'c');
  for (const { places } of Object.values(plain.layout.frames)) for (const id of Object.keys(places))
    if (id[0] === 'c') delete places[id];
  equal(stepRows(plain, ['quote'], -1, 'wide'), null, 'no columns');
  plain.layout.frames.wide.places = { title: { area: [1, 1, 2, 9] }, quote: { area: [2, 9, 3, 17] },
    button: { area: [3, 1, 4, 9] } };
  equal(stepRows(plain, ['quote'], -1, 'wide'), null, 'one below the other, each to its side, is no row');
  const held = dropRows(start, ['c0p'], [3, 11, 4, 17], 3, 'wide'), now = areas(run(start, held.ops));
  deepEqual([now.c0p, now.c1p], ['3,11,4,17', '3,5,4,11'], 'dropped on another in its row, the two change place');
});

test('a host that takes no new order still goes past the row, on the grid alone', () => {
  const start = columns(3), { ops } = stepRows(start, ['quote'], -1, 'wide', false);
  ok(ops.every(({ op }) => op === 'place'));
  const up = run(start, ops);
  equal(order(up), order(step(start, 'quote', -1)));
  equal(read(up), read(start));
});

test('the page a drag is drawn on ahead takes only the steps for the page in sight', () => {
  const start = columns(3), { ops } = dropRows(start, ['quote'], [4, 5, 5, 21], 3.4, 'wide');
  const phone = { op: 'place', id: 'quote', frame: 'compact', area: [2, 1, 3, 9] };
  deepEqual(areas(placed(start, 'wide', [...ops, phone])), areas(run(start, ops)));
});
