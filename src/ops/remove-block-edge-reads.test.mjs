import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { OpRefused } from './place.js';
import { applyRemoveBlock, closeEmptyRows, restoreRemovedBlock } from './remove-block.js';
import { MAX_DEPTH } from './remove-block-read.js';

/** @typedef {import('./remove-block.js').RestoreOp} RestoreOp */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/types.js').Place} Place */

const ProxyCtor = Proxy;
// The row test runs this file in a worker, which only closes the rows and posts them, so a hang can be cut off.
const it = isMainThread ? test : () => {};
if (!isMainThread) {
  const places = { a: { area: [2 ** 53, 1, 2 ** 53 + 2, 3] }, b: { area: [1, 1, 2, 3] } };
  const moved = closeEmptyRows(/** @type {Record<string, Place>} */ (/** @type {unknown} */ (places)));
  parentPort?.postMessage({ moved, a: places.a.area });
}
const section = () => /** @type {Section} */ (/** @type {unknown} */ ({ type: 'section', id: 's1', blocks: [
  { id: 'a', type: 'heading', heading: 'Reading order' }, { id: 'b', type: 'divider' }, { id: 'c', type: 'divider' },
], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } } }, relations: [] } }));
const op = (/** @type {object} */ more = {}) => ({ op: 'remove-block', id: 'b', ...more });
const ids = (/** @type {{ section: Section }} */ r) => r.section.blocks.map((b) => b.id);

/** `whole` with an object for its id. @param {Section} whole */
const idless = (whole) => /** @type {Section} */ (/** @type {unknown} */ ({ ...whole, id: {} }));

/** The code of the OpRefused `run` throws. @param {() => unknown} run */
function refusal(run) {
  /** @type {unknown} */ let caught;
  try { run(); } catch (error) { caught = error; }
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  return /** @type {OpRefused} */ (caught).code;
}

/** `height` objects nested under `next`, ending at `end`. @param {number} height @param {unknown} end */
function chain(height, end) {
  /** @type {unknown} */ let node = end;
  for (let i = 0; i < height; i++) node = { next: node };
  return node;
}

/** A proxy over `target` that counts each trap it runs in `reads`. @param {object} target
 * @param {Record<string, number>} reads */
function counted(target, reads) {
  const handler = /** @type {ProxyHandler<object>} */ (Object.create(null));
  for (const name of ['get', 'getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'has', 'apply']) {
    /** @type {Record<string, unknown>} */ (handler)[name] = (/** @type {unknown[]} */ ...args) => {
      reads[name] = (reads[name] ?? 0) + 1;
      return /** @type {(...a: unknown[]) => unknown} */ (Reflect[/** @type {'get'} */ (name)])(...args);
    };
  }
  return new ProxyCtor(target, handler);
}

it('an op the section also holds is described once, and a shallow op\'s values are charged too', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const shared = counted(op({ section: 's1' }), reads), held = section();
  /** @type {Data} */ (held.blocks[2]).note = shared;
  deepEqual(ids(applyRemoveBlock(held, shared)), ['a', 'c']);
  equal(reads.ownKeys, 1);
  equal(reads.getPrototypeOf, 1);
  equal(reads.getOwnPropertyDescriptor, 3);
  equal(reads.get, undefined);
  /** @type {Data} */ const fenced = op();
  for (let i = 0; i < 40000; i++) fenced[`f${i}`] = i;
  equal(refusal(() => applyRemoveBlock(section(), fenced)), 'op');
  for (let i = 0; i < 20000; i++) delete fenced[`f${i}`];
  deepEqual(ids(applyRemoveBlock(section(), fenced)), ['a', 'c']);
});

it('a sparse list or one with a fractional length is refused as unreadable, not passed or thrown', () => {
  const holey = section();
  delete holey.blocks[1];
  equal(refusal(() => applyRemoveBlock(holey, op({ id: 'c' }), true)), 'section');
  let items = 0;
  const odd = new ProxyCtor([{ id: 'x', type: 'divider' }], {
    getOwnPropertyDescriptor: (t, key) => {
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      if (key !== 'length') items++;
      return key === 'length' && entry ? { ...entry, value: 1.5 } : entry;
    },
  });
  equal(refusal(() => applyRemoveBlock({ ...section(), blocks: odd }, op())), 'section');
  equal(items, 0);
});

it('a function or callable proxy anywhere in what is read is refused before a trap runs', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
  const back = { ...local.inverse, block: counted(function block() {}, reads) };
  equal(refusal(() => restoreRemovedBlock(local.section, /** @type {RestoreOp} */ (/** @type {unknown} */ (back)))),
    'op');
  const inner = section();
  /** @type {Data} */ (inner.blocks[2]).note = counted(() => 1, reads);
  equal(refusal(() => applyRemoveBlock(inner, op())), 'section');
  deepEqual(reads, {});
});

it('a function or callable proxy as the op section is refused as a section, by remove and restore, unrun', () => {
  /** @type {Record<string, number>} */ const reads = {};
  equal(refusal(() => applyRemoveBlock(section(), op({ section: counted(() => 's1', reads) }))), 'section');
  equal(refusal(() => applyRemoveBlock(section(), op({ section: () => 's1' }))), 'section');
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
  const aimed = { ...local.inverse, section: counted(() => 's1', reads) };
  equal(refusal(() => restoreRemovedBlock(local.section, /** @type {RestoreOp} */ (/** @type {unknown} */ (aimed)))),
    'section');
  deepEqual(reads, {});
});

it('an empty object at the depth cap passes in either order, one with a value under it fails in either', () => {
  for (const leaf of [() => ({}), () => ({ k: 1 })]) {
    for (const order of [['deep', 'near'], ['near', 'deep']]) {
      const end = leaf(), held = section(), holder = /** @type {Data} */ (held.blocks[2]);
      for (const key of order) holder[key] = key === 'near' ? end : chain(MAX_DEPTH - 3, end);
      const run = () => applyRemoveBlock(held, op());
      if (Object.keys(end).length) equal(refusal(run), 'section', order.join(' then '));
      else deepEqual(ids(run()), ['a', 'c'], order.join(' then '));
    }
  }
});

it('closing rows past 2^53 ends, and moves the block up by whole rows', async () => {
  const worker = new Worker(new URL(import.meta.url));
  const got = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve('hung'), 3000);
    worker.once('message', (message) => { clearTimeout(timer); resolve(message); });
  });
  await worker.terminate();
  deepEqual(got, { moved: { a: [2 ** 53, 1, 2 ** 53 + 2, 3] }, a: [2, 1, 4, 3] });
});

it('a remove whose op section or section id is an object is refused, never stringified', () => {
  let runs = 0;
  const loud = { [Symbol.toPrimitive]() { runs++; throw new Error('toPrimitive ran'); },
    toString() { runs++; return 's1'; } };
  equal(refusal(() => applyRemoveBlock(section(), op({ section: loud }))), 'section');
  equal(refusal(() => applyRemoveBlock(section(), op({ section: counted({}, {}) }))), 'section');
  equal(refusal(() => applyRemoveBlock(idless(section()), op({ section: 's1' }))), 'section');
  equal(runs, 0);
});

it('a restore whose op section, section id, index or block id is an object is refused, never stringified', () => {
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
  /** @param {Data} more */
  const back = (more) => /** @type {RestoreOp} */ (/** @type {unknown} */ ({ ...local.inverse, ...more }));
  equal(refusal(() => restoreRemovedBlock(local.section, back({ section: {} }))), 'section');
  equal(refusal(() => restoreRemovedBlock(idless(local.section), back({}))), 'section');
  equal(refusal(() => restoreRemovedBlock(local.section, back({ index: {} }))), 'block');
  equal(refusal(() => restoreRemovedBlock(local.section, back({ block: { id: {}, type: 'heading' } }))), 'block');
});
