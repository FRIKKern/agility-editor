// applyOp reads its section and op once per call as own data: no accessor, prototype member, replaced built-in,
// second trap answer or coercion hook reaches a verb, and every read is charged to one bounded budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, OpRefused } from './place.js';
import { DEPTH, STEPS } from './place-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./place.js').ArrangeOp} ArrangeOp */
/** @param {unknown} v @returns {Section} */
const asSection = (v) => /** @type {Section} */ (v);
/** @param {unknown} v @returns {ArrangeOp} */
const asOp = (v) => /** @type {ArrangeOp} */ (v);

const fresh = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }, { type: 'text', id: 'p1' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: {
        h1: { area: [1, 2, 5, 16], z: 1 },
        img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }],
  },
});
const MOVE = { op: 'place', section: 's1', frame: 'wide', id: 'img', area: [2, 10, 9, 25], z: 3 };

/** @param {() => unknown} run @param {string} code */
function refuses(run, code) {
  assert.throws(run, (error) => error instanceof OpRefused && error.code === code && error.name === 'OpRefused');
}

/** A proxy over `target` that counts each trap by name and key. @param {object} target @param {Map<string, number>} log
 * @param {Partial<ProxyHandler<object>>} [over] */
function counted(target, log, over = {}) {
  /** @param {string} name */
  const tick = (name) => log.set(name, (log.get(name) ?? 0) + 1);
  return new Proxy(target, {
    getPrototypeOf: (t) => (tick('proto'), Reflect.getPrototypeOf(t)),
    ownKeys: (t) => (tick('keys'), over.ownKeys ? over.ownKeys(t) : Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (tick(`describe ${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
    get: (t, k) => (tick(`get ${String(k)}`), Reflect.get(t, k)),
    has: (t, k) => (tick(`has ${String(k)}`), Reflect.has(t, k)),
  });
}

test('lists keep their holes and trailing length, and a lying or reversed list is read as a list reads', () => {
  const s = fresh(), relations = [{ rel: 'lead', block: 'h1' }, , ,];
  s.layout.relations = /** @type {typeof s.layout.relations} */ (relations);
  const out = applyOp(asSection(s), asOp({ op: 'relate', relation: { rel: 'x', block: 'p1' } }));
  const list = out.section.layout.relations;
  assert.equal(list.length, 4);
  assert.deepEqual([0 in list, 1 in list, 2 in list, 3 in list], [true, false, false, true]);
  const back = applyOp(out.section, out.inverse).section.layout.relations;
  assert.equal(back.length, 3);
  for (const length of [1.5, -1, 2 ** 32, '1']) {
    const liar = new Proxy([{ rel: 'lead', block: 'h1' }], { getOwnPropertyDescriptor: (t, k) => k === 'length'
      ? { value: length, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, k) });
    const t = fresh();
    t.layout.relations = /** @type {typeof t.layout.relations} */ (liar);
    assert.throws(() => applyOp(asSection(t), asOp({ op: 'unrelate', index: 0 })));
  }
  const log = new Map(), items = [{ rel: 'a', block: 'h1' }, { rel: 'b', block: 'img' }];
  const reversed = counted(items, log, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  const r = fresh();
  r.layout.relations = /** @type {typeof r.layout.relations} */ (reversed);
  const kept = applyOp(asSection(r), asOp({ op: 'unrelate', index: 0 }));
  assert.deepEqual(kept.section.layout.relations, [{ rel: 'b', block: 'img' }]);
  assert.deepEqual(kept.inverse, { op: 'relate', relation: { rel: 'a', block: 'h1' }, at: 0 });
  assert.equal(log.get('describe length'), 1);
});

test('a shared subtree is charged each time it is met, and depth is checked through a reused copy', () => {
  /** @type {unknown} */ let wide = [0];
  for (let i = 0; i < 40; i++) wide = [wide, wide];
  const started = performance.now();
  assert.throws(() => applyOp(asSection(fresh()), asOp({ ...MOVE, derived: { h1: wide } })),
    (e) => e instanceof OpRefused && e.code === 'op' && e.message.includes(`${STEPS} reads`));
  assert.ok(performance.now() - started < 2000);
  /** @type {unknown} */ let tall = 0;
  for (let i = 0; i < DEPTH - 3; i++) tall = [tall];
  const s = fresh();
  Object.assign(s.layout, { shallow: tall, deep: { a: { b: { c: tall } } } });
  assert.throws(() => applyOp(asSection(s), asOp(MOVE)),
    (e) => e instanceof OpRefused && e.code === 'section' && e.message.includes(`deeper than ${DEPTH}`));
  const cycle = fresh();
  Object.assign(cycle.layout, { self: cycle.layout });
  refuses(() => applyOp(asSection(cycle), asOp(MOVE)), 'section');
});

test('the op and the section are left as given, and what comes back is detached ordinary data', () => {
  const s = fresh(), op = { ...MOVE, derived: undefined }, before = JSON.stringify([s, op]);
  const out = applyOp(asSection(s), asOp(op));
  assert.equal(JSON.stringify([s, op]), before);
  assert.equal(Object.getPrototypeOf(out.section), Object.prototype);
  assert.equal(Object.getPrototypeOf(out.section.layout.frames.wide.places.img), Object.prototype);
  assert.deepEqual(out.inverse, { op: 'place', frame: 'wide', id: 'img', area: [1, 14, 12, 25], z: 0, section: 's1' });
  const nullProto = Object.assign(Object.create(null), { ...MOVE });
  assert.deepEqual(applyOp(asSection(fresh()), asOp(nullProto)), out);
  out.section.layout.frames.wide.places.h1.area[0] = 99;
  assert.equal(s.layout.frames.wide.places.h1.area[0], 1);
});
