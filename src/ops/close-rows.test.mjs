// The page a gesture gives is the page its steps give, made one after the other as they are stored.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { closeGesture } from './close-rows.js';
import { applyOp, applyOps } from './place.js';

/** Numbers from 0 up to `n`, the same ones each time. */
function numbers(seed = 7) {
  return (/** @type {number} */ n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
}
/** Blocks here and there, some on each other. @param {(n: number) => number} some */
function page(some) {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 3 + some(4));
  const places = Object.fromEntries(ids.map((id, i) => {
    const row = 1 + i + some(3), col = 1 + some(16);
    return [id, { area: [row, col, row + 1 + some(2), col + 2 + some(6)], ...(some(3) ? {} : { focal: [0.5, 0.2] }),
      ...(some(3) ? {} : { z: some(4) }) }];
  }));
  return /** @type {any} */ ({ type: 'section', id: 's', blocks: ids.map((id) => ({ id, type: 'divider' })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true, places } } } });
}

test('on 400 pages, for one block and for several, rows closed or left open', () => {
  const some = numbers(), seen = { closed: 0, open: 0 };
  for (let i = 0; i < 400; i++) {
    const base = page(some), start = structuredClone(base), ids = base.blocks.map(({ id }) => id);
    const chosen = ids.slice(0, 1 + some(2)), down = some(9) - 1;
    const ops = chosen.map((id) => {
      const [top, left, bottom, right] = base.layout.frames.wide.places[id].area, by = Math.max(down, 1 - top);
      return /** @type {any} */ ({ op: 'place', section: 's', frame: 'wide', id, area: [top + by, left, bottom + by,
        right] });
    });
    const { ops: steps, section } = closeGesture(base, ops);
    deepEqual(section, steps.reduce((now, op) => applyOp(now, op).section, base), JSON.stringify([base, ops]));
    deepEqual(base, start);
    seen[steps === ops ? 'open' : 'closed']++;
  }
  ok(seen.closed > 40 && seen.open > 40, JSON.stringify(seen));
});

test('several ops at once: the same page and inverses as one by one, and one bad op refuses them all', () => {
  const base = page(numbers(3)), [a, b] = base.blocks.map(({ id }) => id);
  const place = (/** @type {string} */ id, /** @type {number[]} */ area) =>
    /** @type {any} */ ({ op: 'place', section: 's', frame: 'wide', id, area });
  const ops = [place(a, [9, 1, 10, 4]), place(b, [2, 1, 3, 9]), place(a, [4, 2, 5, 4])];
  const { section, inverses } = applyOps(base, ops);
  let one = base;
  equal(inverses.length, 3);
  for (const [i, op] of ops.entries()) {
    const did = applyOp(one, op);
    deepEqual(inverses[i], did.inverse);
    one = did.section;
  }
  deepEqual(section, one);
  deepEqual(applyOps(section, [...inverses].reverse()).section, base);
  throws(() => applyOps(base, [ops[0], place('none', [1, 1, 2, 2])]), { name: 'OpRefused' });
});
