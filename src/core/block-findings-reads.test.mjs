import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { blockFindings, deepFreeze, TYPES } from './block-findings.js';

const TYPE = { code: 'block-type', path: 'b.type', message: `type is one of ${TYPES.join(', ')}` };
const section = (/** @type {any[]} */ ...blocks) => /** @type {any} */ ({ id: 's1', blocks });
const hostile = (/** @type {any} */ target) => new Proxy(target, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
  }
}

test('a getter field never runs and is refused as no data', () => {
  let ran = 0;
  const block = { type: 'heading', id: 'h1', get heading() { ran += 1; return 'Hi'; } };
  deepEqual(blockFindings(section(block), 0, 'b'), [{ code: 'block-field', path: 'b.heading',
    message: 'heading: expected enumerable own data properties' }]);
  equal(ran, 0);
});

test('Object.prototype supplies no type and a hole is never filled from Array.prototype', () => {
  planted(Object.prototype, { type: 'heading' }, () => {
    deepEqual(blockFindings(section({ id: 'h1' }), 0, 'b'), [TYPE]);
  });
  planted(Array.prototype, { 0: { type: 'heading', id: 'h1' } }, () => {
    deepEqual(blockFindings(/** @type {any} */ ({ id: 's1', blocks: [, { type: 'heading', id: 'h2' }] }), 0, 'b'),
      [TYPE]);
  });
});

test('a hostile, revoked or missing section, list or block is refused as no type and throws nothing', () => {
  const cases = [
    section(hostile({})), section(revoked()), { id: 's1', blocks: hostile([]) }, { id: 's1', blocks: revoked() },
    hostile({}), revoked(), undefined, null, section(), section(null), section(7), section(['heading']),
  ];
  for (const value of cases) deepEqual(blockFindings(/** @type {any} */ (value), 0, 'b'), [TYPE]);
  for (const index of [-1, 1, 0.5, NaN]) deepEqual(blockFindings(section({ type: 'heading', id: 'h1' }), index, 'b'),
    [TYPE]);
});

test('deepFreeze freezes a cycle and a shared child once and returns', () => {
  /** @type {any} */ const loop = { name: 'loop' };
  loop.self = loop;
  loop.list = [loop, { back: loop }];
  equal(deepFreeze(loop), loop);
  ok(Object.isFrozen(loop) && Object.isFrozen(loop.list) && Object.isFrozen(loop.list[1]));
  let listed = 0;
  const shared = new Proxy({ n: 1 }, { ownKeys(t) { listed += 1; return Reflect.ownKeys(t); } });
  deepFreeze({ a: shared, b: [shared, shared] });
  // Once to walk it and once inside Object.freeze, however often it is reached.
  equal(listed, 2);
});
