import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from './place.js';
import { applyRemoveBlock, restoreRemovedBlock } from './remove-block.js';
import { MAX_DEPTH } from './remove-block-read.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, ProxyCtor = Proxy, hasOwn = Object.hasOwn;

/** @typedef {import('./remove-block.js').RestoreOp} RestoreOp */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/types.js').Section} Section */

const section = () => /** @type {Section} */ (/** @type {unknown} */ ({ type: 'section', id: 's1', blocks: [
  { id: 'a', type: 'heading', heading: 'Reading order' }, { id: 'b', type: 'divider' }, { id: 'c', type: 'divider' },
], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } } }, relations: [] } }));
const op = (/** @type {object} */ more = {}) => ({ op: 'remove-block', id: 'b', ...more });
const ids = (/** @type {{ section: { blocks: { id: string }[] } }} */ r) => r.section.blocks.map((b) => b.id);

/** Runs `body` with `fields` (descriptors) on `target`, then puts back what they replaced.
 * @param {object} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = ownKeys(fields), before = names.map((name) => describe(target, name));
  try {
    for (const name of names) define(target, name, { configurable: true, ...fields[name] });
    body();
  } finally {
    names.forEach((name, i) => {
      const was = before[i];
      if (was) define(target, name, was);
      else remove(target, name);
    });
  }
}

/** The code of the OpRefused `run` throws, with its own fields. @param {() => unknown} run */
function refusal(run) {
  /** @type {unknown} */ let caught;
  try { run(); } catch (error) { caught = error; }
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  return /** @type {OpRefused} */ (caught).code;
}

/** A chain of `height` objects, `{ next: { next: ... } }`, ending at `end`.
 * @param {number} height @param {unknown} end */
function chain(height, end = 1) {
  /** @type {unknown} */ let node = end;
  for (let i = 0; i < height; i++) node = { next: node };
  return node;
}

test('a removed block, its inverse and the section are the same as before for plain data, and share nothing', () => {
  const input = section(), moved = applyRemoveBlock(input, op({ section: 's1', ifRev: 3 }));
  deepEqual(ids(moved), ['a', 'c']);
  deepEqual(moved.inverse, { op: 'insert-after', section: 's1', afterId: 'a', block: { id: 'b', type: 'divider' } });
  notEqual(moved.section.blocks[0], input.blocks[0]);
  notEqual(/** @type {{ block: object }} */ (moved.inverse).block, input.blocks[1]);
  deepEqual(input, section());
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
  deepEqual(local.inverse, { op: 'restore-removed-block', section: 's1', index: 0,
    block: { id: 'a', type: 'heading', heading: 'Reading order' }, places: { wide: { area: [1, 1, 2, 3] } } });
  deepEqual(restoreRemovedBlock(local.section, /** @type {RestoreOp} */ (local.inverse)).section, section());
  for (const [index, at] of [[-1, 1], [0.5, 0], ['1', 1], [NaN, 0]]) {
    const shifted = /** @type {RestoreOp} */ (/** @type {unknown} */ ({ ...local.inverse, index }));
    equal(restoreRemovedBlock(local.section, shifted).section.blocks[+at].id, 'a', `${index}`);
  }
});

test('getters on the op, the section and its blocks are never called', () => {
  let calls = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { calls++; return value; }, enumerable: true });
  const sly = op();
  define(sly, 'id', getter('b'));
  equal(refusal(() => applyRemoveBlock(section(), sly)), 'block');
  const hidden = section();
  define(hidden.blocks[1], 'id', getter('b'));
  equal(refusal(() => applyRemoveBlock(hidden, op())), 'section');
  const late = section();
  define(late, 'blocks', getter(section().blocks));
  equal(refusal(() => applyRemoveBlock(late, op())), 'section');
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true), back = { ...local.inverse };
  define(back, 'block', getter({ id: 'a', type: 'heading' }));
  const sly2 = /** @type {RestoreOp} */ (/** @type {unknown} */ (back));
  equal(refusal(() => restoreRemovedBlock(local.section, sly2)), 'op');
  equal(calls, 0);
});

test('a block list, an id, a binding or frames planted on a prototype are not read as the section\'s own', () => {
  planted(Object.prototype, { blocks: { value: section().blocks, writable: true } }, () => {
    const bare = section();
    remove(bare, 'blocks');
    equal(refusal(() => applyRemoveBlock(bare, op())), 'section');
  });
  planted(Object.prototype, { binding: { value: { field: 'title' }, writable: true } }, () => {
    deepEqual(ids(applyRemoveBlock(section(), op())), ['a', 'c']);
  });
  planted(Object.prototype, { id: { value: 'b', writable: true } }, () => {
    const nameless = section();
    remove(nameless.blocks[0], 'id');
    const moved = applyRemoveBlock(nameless, op());
    equal(moved.section.blocks.length, 2);
    equal(hasOwn(moved.section.blocks[0], 'id'), false);
    equal(/** @type {{ block: Data }} */ (moved.inverse).block.type, 'divider');
  });
  planted(Array.prototype, { 1: { value: { id: 'b', type: 'divider' }, writable: true } }, () => {
    const holey = section();
    delete holey.blocks[1];
    equal(refusal(() => applyRemoveBlock(holey, op())), 'section');
  });
});

test('hostile and revoked proxies come back as refusals, never as their own errors', () => {
  const trap = () => { throw new Error('a trap ran'); };
  const gone = ProxyCtor.revocable(op(), {});
  gone.revoke();
  equal(refusal(() => applyRemoveBlock(section(), gone.proxy)), 'op');
  equal(refusal(() => applyRemoveBlock(section(), new ProxyCtor(op(), { ownKeys: trap }))), 'op');
  equal(refusal(() => applyRemoveBlock(new ProxyCtor(section(), { getPrototypeOf: trap }), op())), 'section');
  const loud = { ...section(), blocks: new ProxyCtor(section().blocks, { getOwnPropertyDescriptor: trap }) };
  equal(refusal(() => applyRemoveBlock(loud, op())), 'section');
  const list = ProxyCtor.revocable([], {});
  list.revoke();
  equal(refusal(() => applyRemoveBlock({ ...section(), blocks: list.proxy }, op())), 'section');
});

test('the op, the section, its list and its blocks are each read once: a stateful proxy cannot answer two ways', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const count = (/** @type {string} */ name) => (reads[name] = (reads[name] ?? 0) + 1);
  /** @param {object} second @param {string} name @returns {ProxyHandler<object>} */
  const shifty = (second, name) => ({
    getPrototypeOf: (t) => count(`${name} proto`) === 1 ? Reflect.getPrototypeOf(t) : null,
    ownKeys: (t) => (count(`${name} keys`), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) =>
      Reflect.getOwnPropertyDescriptor(count(`${name} ${String(key)}`) === 1 ? t : second, key),
  });
  const base = section(), block = new ProxyCtor(base.blocks[1], shifty({ id: 'c' }, 'block'));
  const list = new ProxyCtor([base.blocks[0], block, base.blocks[2]], shifty([], 'list'));
  const whole = new ProxyCtor({ ...base, blocks: list }, shifty({ ...base, id: 's2', blocks: [] }, 'section'));
  const moved = applyRemoveBlock(whole, new ProxyCtor(op({ section: 's1' }), shifty(op({ id: 'c' }), 'op')));
  deepEqual(ids(moved), ['a', 'c']);
  deepEqual(moved.inverse, { op: 'insert-after', section: 's1', afterId: 'a', block: { id: 'b', type: 'divider' } });
  for (const [name, times] of Object.entries(reads)) equal(times, 1, `${name} read ${times} times`);
  ok(reads['op id'] && reads['section blocks'] && reads['list 1'] && reads['block id'] && reads['block proto']);
});

test('a list that lies about its length, or lists a symbol, is refused before an item is described', () => {
  let items = 0;
  /** @param {(keys: (string | symbol)[]) => (string | symbol)[]} keys @param {number} [length] */
  const lying = (keys, length) => new ProxyCtor(section().blocks, {
    ownKeys: (t) => keys(Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => {
      if (key !== 'length') items++;
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      return key === 'length' && length !== undefined && entry ? { ...entry, value: length } : entry;
    },
  });
  for (const blocks of [lying((k) => k, 2 ** 32), lying((k) => k, 2), lying((k) => [...k, Symbol('x')]),
    lying((k) => [...k, 'x']), lying((k) => [...k, '7'])]) {
    equal(refusal(() => applyRemoveBlock({ ...section(), blocks }, op())), 'section');
  }
  equal(items, 0);
});

test('nesting past the depth cap is refused, in whichever order a shared object is reached', () => {
  const deep = section();
  /** @type {Data} */ (deep.blocks[2]).note = chain(MAX_DEPTH + 10);
  equal(refusal(() => applyRemoveBlock(deep, op())), 'section');
  const ok200 = section();
  /** @type {Data} */ (ok200.blocks[2]).note = chain(MAX_DEPTH - 10);
  deepEqual(ids(applyRemoveBlock(ok200, op())), ['a', 'c']);
  const shared = chain(MAX_DEPTH - 20);
  for (const order of [['short', 'long'], ['long', 'short']]) {
    const reused = section(), holder = /** @type {Data} */ (reused.blocks[2]);
    for (const key of order) holder[key] = key === 'short' ? shared : chain(40, shared);
    equal(refusal(() => applyRemoveBlock(reused, op())), 'section', order.join(' then '));
  }
});

test('every visit counts against one call\'s budget, memo hits included, and the next call starts afresh', () => {
  const shared = { kind: 'note' };
  const notes = (/** @type {number} */ lists) => {
    const big = section();
    /** @type {Data} */ (big.blocks[2]).notes = Array.from({ length: lists }, () => Array(20000).fill(shared));
    return big;
  };
  // One list of 20 000 references: 20 001 keys and 20 000 visits, inside the budget.
  deepEqual(ids(applyRemoveBlock(notes(1), op())), ['a', 'c']);
  deepEqual(ids(applyRemoveBlock(notes(1), op())), ['a', 'c']);
  // Two lists: 40 000 keys alone are still inside it; the 40 000 memo hits on `shared` carry it over.
  equal(refusal(() => applyRemoveBlock(notes(2), op())), 'section');
  deepEqual(ids(applyRemoveBlock(notes(1), op())), ['a', 'c']);
});

test('built-ins replaced after load change neither the remove, its inverse, the restore nor a refusal', () => {
  /** @type {[object, PropertyKey][]} */ const spots = [[Array.prototype, 'splice'], [Array.prototype, 'findIndex'],
    [Array.prototype, 'some'], [Array.prototype, Symbol.iterator], [Object, 'entries'], [Object, 'fromEntries'],
    [Object, 'hasOwn'], [Object, 'keys'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'],
    [Reflect, 'apply'], [globalThis, 'structuredClone'], [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set']];
  const saved = spots.map(([target, key]) => describe(target, key));
  /** @type {unknown[]} */ let got = [];
  /** @type {unknown} */ let refused;
  try {
    for (let i = 0; i < spots.length; i++) define(spots[i][0], spots[i][1], { configurable: true, writable: true,
      value() { throw new Error('a replaced built-in ran'); } });
    const moved = applyRemoveBlock(section(), op());
    const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
    const back = restoreRemovedBlock(local.section, /** @type {RestoreOp} */ (local.inverse));
    got = [moved.section, moved.inverse, back.section];
    try { applyRemoveBlock(section(), op({ id: 'zz' })); } catch (error) { refused = error; }
  } finally {
    for (let i = 0; i < spots.length; i++) {
      define(spots[i][0], spots[i][1], /** @type {PropertyDescriptor} */ (saved[i]));
    }
  }
  const kept = section();
  kept.blocks.splice(1, 1);
  deepEqual(got, [kept, { op: 'insert-after', afterId: 'a', block: { id: 'b', type: 'divider' } }, section()]);
  equal(refusal(() => { throw refused; }), 'block');
});
