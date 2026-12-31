import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import { createSession } from './session.js';
import { MAX_DEPTH, MAX_VISITS, sessionReader } from './session-read.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ applyUserOp: (i: unknown, w: unknown) => unknown, getSnapshot: () => { doc: Data } }} Loose */

const open = /** @type {(d: unknown, s: unknown) => Loose} */ (/** @type {unknown} */ (createSession));
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const ProxyCtor = Proxy, hasOwn = Object.hasOwn;

/** A draft whose second block carries `extra`; the block sits 4 levels below the draft. @param {unknown} extra */
const draft = (extra) => ({ _rev: 'start', type: 'page', title: 'First draft', sections: [{
  id: 'main', type: 'section',
  blocks: [{ id: 'lead', type: 'heading', heading: 'Standalone', level: 1 }, { id: 'card', type: 'callout', extra }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places: { lead: { area: [1, 1, 4, 11] } } }, compact: { cols: 8 } },
    relations: [{ rel: 'lead', block: 'lead' }] } }] });
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });
/** The `extra` level: draft 0, sections 1, section 2, blocks 3, block 4, extra 5. */
const EXTRA = 5;

/** Whether a session opens on `draft(extra)`; a refusal must be the draft's. @param {unknown} extra */
function opens(extra) {
  try { open(draft(extra), schema()); return true; } catch (error) {
    ok(error instanceof OpRefused, `expected an OpRefused, got ${String(error)}`);
    equal(/** @type {OpRefused} */ (error).code, 'draft');
    return false;
  }
}

/** A chain of `height` objects, `{ next: { next: ... } }`, ending at `end`.
 * @param {number} height @param {unknown} end */
function chain(height, end) {
  /** @type {unknown} */ let node = end;
  for (let i = 0; i < height; i++) node = { next: node };
  return node;
}

/** A list of `count` copies of `item`. @param {number} count @param {unknown} item */
function many(count, item) {
  /** @type {unknown[]} */ const list = [];
  for (let i = 0; i < count; i++) list[i] = item;
  return list;
}

test('the depth cap is checked on every visit, a primitive leaf included', () => {
  const top = MAX_DEPTH - EXTRA;
  equal(opens(chain(top, 1)), true);
  equal(opens(chain(top + 1, 1)), false);
  equal(opens(chain(top + 1, undefined)), false);
  equal(opens(chain(top + 1, null)), false);
  // An empty object or list reads no level below itself.
  equal(opens(chain(top, {})), true);
  equal(opens(chain(top, [])), true);
  equal(opens(chain(top + 1, [])), false);
});

test('a shared object met again through the memo meets the same depth cap as a fresh read', () => {
  for (const [height, end] of /** @type {[number, unknown][]} */ ([[10, 1], [0, {}], [0, []], [3, []]])) {
    const fresh = () => chain(height, end);
    for (const gap of [MAX_DEPTH - EXTRA - height - 1, MAX_DEPTH - EXTRA - height]) {
      const shared = fresh();
      const reused = opens({ a: shared, b: chain(gap, shared) });
      equal(reused, opens({ a: fresh(), b: chain(gap, fresh()) }), `height ${height}, gap ${gap}`);
    }
  }
});

test('every visit is charged to the call, so memo hits alone push a call past its budget', () => {
  const shared = {};
  // Keys and the first read of `shared` stay well under the budget: about 0.6 of it.
  const count = Math.floor(MAX_VISITS * 0.6);
  equal(opens(many(count, shared)), false);
  equal(opens(many(Math.floor(MAX_VISITS * 0.4), shared)), true);
  // Primitives, nullish values and an own undefined are visits too.
  for (const item of [0, null, undefined, 'x']) equal(opens(many(count, item)), false, String(item));
});

test('the budget belongs to one call, never to the module', () => {
  const half = Math.floor(MAX_VISITS * 0.4);
  for (let i = 0; i < 4; i++) equal(opens(many(half, i)), true);
  const s = open(draft(many(half, 1)), schema());
  for (let i = 0; i < 4; i++) {
    const op = { op: 'place', frame: 'wide', id: 'lead', area: [2 + (i % 2), 2, 5, 11], note: many(half, i) };
    // Each call reads about 0.8 of the budget, so four calls read well past one budget between them.
    const write = { ifRev: i === 0 ? 'start' : `r${i}`, rev: `r${i + 1}`, label: 'Moved' };
    deepEqual(s.applyUserOp(op, write), { ok: true }, `call ${i}`);
  }
});

test('an own undefined stays apart from a missing key, in records and lists', () => {
  const s = open(draft({ note: undefined, list: [undefined, 'x'] }), schema());
  const block = /** @type {{ sections: { blocks: Data[] }[] }} */ (/** @type {unknown} */ (s.getSnapshot().doc));
  const extra = /** @type {{ note: unknown, list: unknown[] }} */ (block.sections[0].blocks[1].extra);
  ok(hasOwn(extra, 'note'));
  deepEqual(extra.list, [undefined, 'x']);
  ok(hasOwn(extra.list, 0));
});

test('a list is whole before any item is described, and a planted index never answers', () => {
  let calls = 0;
  const before = describe(Array.prototype, 9);
  define(Array.prototype, 9, { configurable: true, get() { calls++; return { id: 'ghost', type: 'heading' }; } });
  try {
    const holes = [1, 2];
    holes.length = 12;
    equal(opens(holes), false);
    const extraKey = Object.assign([1, 2], { more: 3 });
    equal(opens(extraKey), false);
  } finally {
    if (before) define(Array.prototype, 9, before);
    else remove(Array.prototype, 9);
  }
  equal(calls, 0);
  /** @type {string[]} */ const log = [];
  const lying = new ProxyCtor([1, 2, 3], {
    ownKeys: () => ['0', '1', '5', 'length'],
    getOwnPropertyDescriptor(target, key) {
      log.push(String(key));
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  equal(opens(lying), false);
  deepEqual(log.filter((key) => key !== 'length'), []);
});

test('an unreadable object stays unreadable for the rest of the call, read once', () => {
  let traps = 0;
  const bad = new ProxyCtor({}, { getPrototypeOf() { traps++; throw new Error('boom'); } });
  const reader = sessionReader();
  equal(reader.read(bad), reader.unread);
  equal(reader.read({ again: bad }), reader.unread);
  equal(reader.read([bad]), reader.unread);
  equal(traps, 1);
  const cycle = /** @type {Data} */ ({});
  cycle.self = cycle;
  equal(reader.read(cycle), reader.unread);
  bare(sessionReader().read({ a: 1 }));
});

/** A copied record has no prototype. @param {unknown} copy */
function bare(copy) {
  equal(Object.getPrototypeOf(copy), null);
}
