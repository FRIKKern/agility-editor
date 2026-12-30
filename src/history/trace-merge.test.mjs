import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import { MAX_ENTRIES, compareStamps, mergeTraces, orderTraces, safeName } from './trace-merge.js';

/** @typedef {import('./trace-merge.js').StampedOp} StampedOp */

/** @param {string} clientId @param {number} seq @param {number} lamport @param {Record<string, any>} op */
const stamp = (clientId, seq, lamport, op) => ({ clientId, seq, lamport, op });
/** @param {string} id @param {number} value */
const put = (id, value) => ({ op: 'put', section: 's', id, value });

/** A tiny register document: `put` writes one id, values over 9 are refused like a seam 1 fault. */
const step = (/** @type {Record<string, number>} */ doc, /** @type {any} */ op) => {
  if (op.op !== 'put') throw new OpRefused('op', 'unknown verb');
  if (op.value > 9) throw new OpRefused('invalid', 'too big');
  return { ...doc, [op.id]: op.value };
};

/** @param {number} seed */
function random(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {() => number} rnd @param {any[]} list */
function shuffle(rnd, list) {
  const out = [...list];
  for (let k = out.length - 1; k > 0; k -= 1) {
    const j = Math.floor(rnd() * (k + 1));
    [out[k], out[j]] = [out[j], out[k]];
  }
  return out;
}

test('stamps sort by lamport, then client id in code-unit order, then seq', () => {
  const op = put('x', 1);
  const list = [stamp('b', 1, 2, op), stamp('a', 2, 2, op), stamp('a', 1, 2, op), stamp('Z', 9, 2, op),
    stamp('z', 7, 1, op)];
  assert.deepEqual([...list].sort(compareStamps).map(({ clientId, seq }) => `${clientId}${seq}`),
    ['z7', 'Z9', 'a1', 'a2', 'b1']);
});

test('a merge depends only on the set of stamped ops, for any split and order of the traces', () => {
  const rnd = random(7);
  for (let run = 0; run < 200; run += 1) {
    const ops = [];
    for (const client of ['a', 'b', 'c']) {
      let lamport = 0;
      for (let seq = 1; seq <= 1 + Math.floor(rnd() * 6); seq += 1) {
        lamport += Math.floor(rnd() * 3);
        ops.push(stamp(client, seq, lamport, put('xyz'[Math.floor(rnd() * 3)], Math.floor(rnd() * 12))));
      }
    }
    const base = { x: 0 };
    const expected = JSON.stringify(mergeTraces(base, [ops], step));
    const mixed = shuffle(rnd, [...ops, ...ops.slice(0, 2).map((s) => structuredClone(s))]);
    const cut = Math.floor(rnd() * mixed.length);
    assert.equal(JSON.stringify(mergeTraces(base, [mixed.slice(cut), mixed.slice(0, cut)], step)), expected);
    assert.equal(JSON.stringify(mergeTraces(base, [mixed.slice(0, cut), [], mixed.slice(cut)], step)), expected);
    assert.deepEqual(base, { x: 0 });
    const { doc } = mergeTraces(base, [ops], step);
    assert.ok(Object.values(doc).every((value) => value <= 9), 'a refused value is never stored');
  }
});

test('retries collapse, key order does not matter, and a reused stamp refuses both of its ops', () => {
  const first = stamp('a', 1, 1, { op: 'put', section: 's', id: 'x', value: 1 });
  const reordered = { lamport: 1, op: { value: 1, id: 'x', section: 's', op: 'put' }, seq: 1, clientId: 'a' };
  const one = mergeTraces({}, [[first], [reordered]], step);
  assert.deepEqual(one.applied, [first]);
  assert.deepEqual(one.rejected, []);
  const clash = stamp('a', 1, 1, put('x', 2));
  const two = mergeTraces({}, [[first, stamp('b', 1, 2, put('y', 3))], [clash]], step);
  assert.deepEqual(two.doc, { y: 3 });
  assert.deepEqual(two.rejected.map(({ stamped, code }) => [stamped.op.value, code]),
    [[1, 'stamp-reused'], [2, 'stamp-reused']]);
});

test('a refused op is reported and the fold keeps going from the last valid document', () => {
  const ok = stamp('a', 1, 1, put('x', 4));
  const big = stamp('b', 1, 2, put('x', 40));
  const odd = stamp('b', 2, 3, { op: 'drop', section: 's' });
  const nameless = stamp('b', 3, 4, { op: 'put', id: 'x', value: 1 });
  const merged = mergeTraces({}, [[ok], [big, odd, nameless]], step);
  assert.deepEqual(merged.doc, { x: 4 });
  assert.deepEqual(merged.rejected.map(({ code }) => code), ['invalid', 'op', 'section']);
});

test('a write over another client\'s keeps the replaced op as a restore; a client\'s own rewrite does not', () => {
  const place = (/** @type {string} */ id, /** @type {number} */ row) =>
    ({ op: 'place', section: 's', frame: 'wide', id, area: [row, 1, row + 1, 2] });
  const steps = (/** @type {any} */ doc) => doc;
  const a1 = stamp('a', 1, 1, place('h1', 1));
  const a2 = stamp('a', 2, 2, place('h1', 2));
  const b1 = stamp('b', 1, 3, place('h1', 3));
  const b2 = stamp('b', 2, 3, place('img', 1));
  const pin = stamp('a', 3, 4, { op: 'pin-frame', section: 's', frame: 'wide', pin: null });
  const { restores } = mergeTraces({}, [[a1, a2, pin], [b1, b2]], steps);
  assert.deepEqual(restores.map(({ winner, loser }) => [winner.clientId + winner.seq, loser.clientId + loser.seq]),
    [['b1', 'a2'], ['a3', 'b1'], ['a3', 'b2']]);
  assert.deepEqual(restores[0].restoreOp, a2.op);
  assert.notEqual(restores[0].restoreOp, restores[0].loser.op);
});

test('prototype names, getters, holes, symbols, -0 and odd objects are refused before any op runs', () => {
  const good = stamp('a', 1, 1, put('x', 1));
  const getter = { ...good };
  Object.defineProperty(getter, 'seq', { get: () => { throw new Error('getter ran'); }, enumerable: true });
  const opGetter = stamp('a', 1, 1, Object.defineProperty({ op: 'put', section: 's', id: 'x' }, 'value',
    { get: () => 1, enumerable: true }));
  const sparse = stamp('a', 1, 1, { op: 'put', section: 's', id: 'x', value: 1, area: [1, , 2] });
  const polluted = JSON.parse('{"clientId":"a","seq":1,"lamport":1,"op":{"op":"put","__proto__":{"x":1}}}');
  const bad = [
    [getter], [opGetter], [sparse], [polluted], [stamp('a', 1, 1, { ...put('x', 1), value: -0 })],
    [stamp('a', 1, 1, { ...put('x', 1), value: NaN })], [stamp('a', 1, 1, { ...put('x', 1), value: undefined })],
    [stamp('a', 1, 1, { ...put('x', 1), [Symbol('k')]: 1 })], [stamp('a', 1, 1, { ...put('x', 1), when: new Date(0) })],
    [stamp('__proto__', 1, 1, put('x', 1))], [stamp('a', -1, 1, put('x', 1))], [stamp('a', 1, 1.5, put('x', 1))],
    [{ ...good, extra: 1 }], [stamp('a', 1, 1, /** @type {any} */ ([]))], [null], [new Proxy(good, {})],
  ];
  for (const trace of bad) {
    assert.throws(() => mergeTraces({}, [trace], () => assert.fail('no op runs')),
      (/** @type {any} */ error) => error instanceof OpRefused && error.code === 'trace');
  }
  assert.throws(() => orderTraces(/** @type {any} */ ({ 0: [good] })), { code: 'trace' });
  assert.throws(() => orderTraces([Array.from({ length: MAX_ENTRIES + 1 }, (_, k) => stamp('a', k, k, put('x', 1)))]),
    { code: 'trace' });
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'x'), false);
});

test('prototype-named targets are refused one op at a time, before the step sees them', () => {
  const names = ['__proto__', 'constructor', 'prototype', '', ' x'];
  const ops = names.flatMap((name, k) => [
    stamp('a', 3 * k + 1, 1, { op: 'put', section: name, id: 'x', value: 1 }),
    stamp('a', 3 * k + 2, 1, { op: 'put', section: 's', id: name, value: 1 }),
    stamp('a', 3 * k + 3, 1, { op: 'insert-after', section: 's', afterId: 'x', block: { id: name } }),
  ]);
  const merged = mergeTraces({}, [ops], () => assert.fail('no op runs'));
  assert.equal(merged.rejected.length, ops.length);
  assert.ok(merged.rejected.every(({ code }) => code === 'section' || code === 'id'));
  assert.equal(safeName('wide'), true);
  assert.equal(safeName('constructor'), false);
});

test('a domain reads each client\'s own view, may mark an op done, and keeps a restore only if it applies', () => {
  const write = (/** @type {string} */ id, /** @type {number} */ value) =>
    ({ op: 'place', section: 's', frame: 'f', id, value });
  const a1 = stamp('a', 1, 1, write('x', 1));
  const b1 = stamp('b', 1, 2, write('y', 2));
  const b2 = stamp('b', 2, 3, write('x', 3));
  const done = stamp('b', 3, 4, { op: 'done', section: 's' });
  /** @type {Record<string, unknown>} */ const seen = {};
  const places = (/** @type {any} */ doc, /** @type {any} */ op) => step(doc, { ...op, op: 'put' });
  const merged = mergeTraces({}, [[a1], [b1, b2, done]], places, {
    intent: (view, op) => JSON.stringify(view) + op.op,
    rewrite: (doc, op, intent) => {
      seen[`${op.id}${op.value}`] = intent;
      return op.op === 'done' ? null : op;
    },
    restore: (op) => ({ ...op, value: 40 }),
  });
  assert.deepEqual(seen.x3, '{"y":2}place', 'b sees its own write, not a\'s');
  assert.deepEqual(merged.doc, { x: 3, y: 2 });
  assert.deepEqual(merged.applied, [a1, b1, b2, done]);
  assert.deepEqual(merged.restores.map(({ loser, restoreOp }) => [loser, restoreOp]), [[a1, null]]);
});
