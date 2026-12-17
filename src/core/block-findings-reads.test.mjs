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

test('an inherited, getter or hidden type names no type, and the getter never runs', () => {
  let ran = 0;
  const inherited = Object.assign(Object.create({ type: 'heading' }), { id: 'h1' });
  const getter = { get type() { ran += 1; return 'heading'; }, id: 'h1' };
  const hidden = Object.defineProperty({ id: 'h1' }, 'type', { value: 'heading', enumerable: false });
  deepEqual(blockFindings(section(inherited), 0, 'b'), [TYPE]);
  deepEqual(blockFindings(section(getter), 0, 'b'), [TYPE]);
  deepEqual(blockFindings(section(hidden), 0, 'b'), [TYPE]);
  equal(ran, 0);
  deepEqual(blockFindings(section({ type: 'heading', id: 'h1' }), 0, 'b'), []);
});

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

test('replaced Array, Object, Set and RegExp methods change no finding, and TYPES stays as it is', () => {
  const bad = section({ type: 'heading', id: 'h1', heading: 7 });
  const look = section({ type: 'callout', id: 'c1', tone: 'info', kind: 'note' });
  const refused = [{ code: 'block-field', path: 'b.heading', message: 'heading: invalid value for heading' }];
  deepEqual(blockFindings(bad, 0, 'b'), refused);
  planted(Array.prototype, { includes: () => false, join: () => 'X' }, () => {
    planted(Object, { entries: () => [] }, () => {
      planted(Set.prototype, { has: () => false }, () => {
        planted(RegExp.prototype, { test: () => false }, () => {
          deepEqual(blockFindings(section({ type: 'heading', id: 'h1' }), 0, 'b'), []);
          deepEqual(blockFindings(bad, 0, 'b'), refused);
          deepEqual(blockFindings(look, 0, 'b'), []);
        });
      });
    });
  });
  equal(Object.isFrozen(TYPES), true);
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

test('the list, the block and each field are described once and never read through get', () => {
  /** @type {string[]} */ const seen = [];
  /** @type {string[]} */ const got = [];
  const watch = (/** @type {any} */ target, /** @type {string} */ tag) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      seen.push(`${tag}:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { seen.push(`${tag}:keys`); return Reflect.ownKeys(t); },
    get(t, key, receiver) { got.push(`${tag}:${String(key)}`); return Reflect.get(t, key, receiver); },
  });
  const value = watch({ id: 's1', blocks: watch([watch({ type: 'heading', id: 'h1' }, 'block')], 'list') }, 'section');
  deepEqual(blockFindings(value, 0, 'b'), []);
  deepEqual(seen, ['section:blocks', 'list:0', 'block:keys', 'block:type', 'block:id']);
  deepEqual(got, []);
  seen.length = 0;
  // A section that is also its own block is described once: `blocks` is not asked for again.
  /** @type {any} */ const self = { id: 's1', type: 'heading', binding: 'title' };
  const both = watch(self, 'self');
  self.blocks = watch([both], 'list');
  deepEqual(blockFindings(both, 0, 'b'),
    [{ code: 'block-binding', path: 'b.binding', message: 'a new block binds no document field' }]);
  deepEqual(seen, ['self:blocks', 'list:0', 'self:keys', 'self:id', 'self:type', 'self:binding']);
  deepEqual(got, []);
});

test('deepFreeze never runs a getter and leaves an inherited value alone', () => {
  let ran = 0;
  const inner = { n: 1 }, kept = { n: 2 };
  const value = Object.defineProperties(Object.create({ kept }), {
    inner: { get() { ran += 1; return inner; }, enumerable: true },
    list: { value: [{ n: 3 }], enumerable: true },
  });
  equal(deepFreeze(value), value);
  equal(ran, 0);
  ok(Object.isFrozen(value) && Object.isFrozen(value.list) && Object.isFrozen(value.list[0]));
  ok(!Object.isFrozen(inner) && !Object.isFrozen(kept));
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

test('replaced Object.values and Object.freeze change nothing deepFreeze does', () => {
  const value = { list: [{ n: 1 }], box: { n: 2 } };
  planted(Object, { values: () => [], freeze: (/** @type {any} */ v) => v }, () => {
    deepFreeze(value);
  });
  ok(Object.isFrozen(value) && Object.isFrozen(value.list) && Object.isFrozen(value.list[0])
    && Object.isFrozen(value.box));
});
