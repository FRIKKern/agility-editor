import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBlockBinding as apply, isBlockBindingOp } from './block-binding.js';
import { OpRefused } from './place.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} section
 * @param {unknown} op */
const applyBlockBinding = (section, op) => apply(/** @type {any} */ (section), /** @type {any} */ (op));

const section = () => ({
  type: 'section', id: 's1',
  blocks: [
    { type: 'heading', id: 'h1', heading: 'Welcome' },
    { type: 'paragraph', id: 'p1', text: 'Body', binding: { field: 'summary' } },
  ],
});

/** A set-block-binding op on `id` for the `title` field. */
const setOp = (id = 'h1') => ({ op: 'set-block-binding', id, field: 'title' });

/** Runs `run` with `key` defined on `proto` by `entry`, then puts back what was there whatever happens, `length`
 * too: an index defined on Array.prototype grows it, and deleting the index does not shrink it.
 * @param {any} proto @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} run */
function planted(proto, key, entry, run) {
  const prior = Object.getOwnPropertyDescriptor(proto, key);
  const length = Object.getOwnPropertyDescriptor(proto, 'length');
  Object.defineProperty(proto, key, { configurable: true, enumerable: false, ...entry });
  try {
    run();
  } finally {
    delete proto[key];
    if (prior) Object.defineProperty(proto, key, prior);
    if (length) Object.defineProperty(proto, 'length', length);
  }
}

/** @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
const polluted = (proto, key, value, run) => planted(proto, key, { value, writable: true }, run);

/** @param {() => unknown} fn @param {string} code */
function refuses(fn, code) {
  /** @type {any} */ let thrown = 'nothing';
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof OpRefused, `expected an OpRefused, got ${String(thrown)}`);
  assert.equal(thrown.code, code);
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});

test('an op takes its verb, section and binding slots as its own data, never Object.prototype', () => {
  polluted(Object.prototype, 'op', 'set-block-binding', () => {
    assert.equal(isBlockBindingOp({ id: 'h1', field: 'title' }), false);
    refuses(() => applyBlockBinding(section(), { id: 'h1', field: 'title' }), 'op');
  });
  polluted(Object.prototype, 'section', 's2', () => {
    const set = setOp();
    const { section: after, inverse } = applyBlockBinding(section(), set);
    assert.deepEqual(after.blocks[0].binding, { field: 'title' });
    assert.equal(Object.hasOwn(inverse, 'section'), false);
  });
  polluted(Object.prototype, 'mode', 'rich', () => {
    const set = applyBlockBinding(section(), setOp());
    assert.deepEqual(set.section.blocks[0].binding, { field: 'title' });
    const cleared = applyBlockBinding(section(), { op: 'clear-block-binding', id: 'p1' });
    assert.deepEqual(cleared.inverse, { op: 'set-block-binding', id: 'p1', field: 'summary' });
  });
  polluted(Object.prototype, 'field', 'title', () => {
    refuses(() => applyBlockBinding(section(), { op: 'set-block-binding', id: 'h1' }), 'binding-path');
  });
  polluted(Object.prototype, 'fallback', 7, () => {
    const set = applyBlockBinding(section(), setOp());
    assert.deepEqual(set.section.blocks[0].binding, { field: 'title' });
  });
});

test('a block is found by its own id, and Array.prototype never supplies one', () => {
  polluted(Object.prototype, 'id', 'h9', () => {
    const s = section();
    s.blocks[0] = /** @type {any} */ ({ type: 'divider' });
    refuses(() => applyBlockBinding(s, setOp('h9')), 'block');
  });
  polluted(Array.prototype, 0, { type: 'heading', id: 'ghost' }, () => {
    const s = section();
    delete s.blocks[0];
    refuses(() => applyBlockBinding(s, setOp('ghost')), 'section');
    refuses(() => applyBlockBinding(s, setOp('p1')), 'section');
  });
});

test('each op field is read once, so a getter cannot answer one way and then another', () => {
  let reads = 0;
  const op = { op: 'set-block-binding', field: 'title' };
  Object.defineProperty(op, 'id', { enumerable: true, get: () => (reads++ === 0 ? 'h1' : 'p1') });
  assert.equal(isBlockBindingOp(op), false);
  refuses(() => applyBlockBinding(section(), op), 'op');
  assert.equal(reads, 0, 'the accessor is refused, never run');
  let verbs = 0;
  const flip = { id: 'p1', field: 'title' };
  Object.defineProperty(flip, 'op', { enumerable: true, get: () => (verbs++ < 2 ? 'clear-block-binding' : 'x') });
  refuses(() => applyBlockBinding(section(), flip), 'op');
  assert.equal(verbs, 0);
});

test('accessors in the section, its blocks or a stored binding are refused, never run', () => {
  let ran = 0;
  const tick = () => (ran++, 'x');
  const s1 = section();
  Object.defineProperty(s1, 'id', { enumerable: true, get: tick });
  refuses(() => applyBlockBinding(s1, setOp()), 'section');
  const s2 = section();
  Object.defineProperty(s2.blocks, 1, { enumerable: true, configurable: true, get: () => (ran++, s2.blocks[0]) });
  refuses(() => applyBlockBinding(s2, setOp()), 'section');
  const s3 = section();
  Object.defineProperty(s3.blocks[0], 'heading', { enumerable: true, get: tick });
  refuses(() => applyBlockBinding(s3, setOp()), 'block');
  const s4 = section();
  Object.defineProperty(s4.blocks[1].binding, 'mode', { enumerable: true, get: tick });
  refuses(() => applyBlockBinding(s4, { op: 'clear-block-binding', id: 'p1' }), 'binding');
  assert.equal(ran, 0);
});

test('a revoked or throwing proxy is refused as data, and only an OpRefused leaves', () => {
  const set = setOp();
  assert.equal(isBlockBindingOp(revoked()), false);
  assert.equal(isBlockBindingOp(throwing({ op: 'set-block-binding' })), false);
  refuses(() => applyBlockBinding(section(), throwing({ ...set })), 'op');
  refuses(() => applyBlockBinding(revoked(), set), 'section');
  refuses(() => applyBlockBinding(throwing(section()), set), 'section');
  refuses(() => applyBlockBinding({ ...section(), blocks: revoked() }, set), 'section');
  refuses(() => applyBlockBinding({ ...section(), blocks: throwing([section().blocks[0]]) }, set), 'section');
  const s = section();
  s.blocks[0] = /** @type {any} */ (throwing(s.blocks[0]));
  refuses(() => applyBlockBinding(s, set), 'block');
  const t = section();
  t.blocks[1] = /** @type {any} */ (revoked());
  refuses(() => applyBlockBinding(t, setOp('p9')), 'block');
  const hostile = { toString() { throw new Error('format'); } };
  refuses(() => applyBlockBinding(section(), { ...set, section: Symbol('s') }), 'section');
  refuses(() => applyBlockBinding({ ...section(), id: hostile }, { ...set, section: 's1' }), 'section');
  refuses(() => applyBlockBinding(section(), { ...set, section: { toString: () => 's1' } }), 'section');
  let asked = 0;
  const v = section();
  v.blocks[0] = /** @type {any} */ (new Proxy(v.blocks[0], {
    getOwnPropertyDescriptor(target, key) {
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'id' && entry && asked++ > 0 ? { ...entry, value: 'p1' } : entry;
    },
  }));
  refuses(() => applyBlockBinding(v, set), 'block');
  const u = section();
  u.blocks[1].binding = /** @type {any} */ (revoked());
  refuses(() => applyBlockBinding(u, { op: 'clear-block-binding', id: 'p1' }), 'binding');
});

test('a block list whose own length is no array length is refused, never walked', () => {
  let walked = 0;
  const blocks = new Proxy(section().blocks, {
    get(target, key, receiver) {
      if (key === 'length') return 2 ** 32;
      if (typeof key === 'string' && /^\d+$/.test(key) && Number(key) >= target.length && ++walked > 8)
        throw new Error('walked past the list');
      return Reflect.get(target, key, receiver);
    },
    getOwnPropertyDescriptor(target, key) {
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'length' && entry ? { ...entry, value: 2 ** 32 } : entry;
    },
  });
  refuses(() => applyBlockBinding({ ...section(), blocks }, setOp('zz')), 'section');
  assert.equal(walked, 0);
});

test('a hardened read keeps a plain section, its other blocks and a __proto__ key as they were', () => {
  const before = section();
  Object.defineProperty(before.blocks[0], '__proto__', { value: 'kept', enumerable: true, writable: true,
    configurable: true });
  const { section: after, inverse } = applyBlockBinding(before, setOp());
  assert.equal(Object.getPrototypeOf(after), Object.prototype);
  assert.equal(Object.getPrototypeOf(after.blocks[0]), Object.prototype);
  assert.equal(Object.getOwnPropertyDescriptor(after.blocks[0], '__proto__')?.value, 'kept');
  assert.equal(after.blocks[1], before.blocks[1]);
  assert.ok(Array.isArray(after.blocks));
  assert.deepEqual(inverse, { op: 'clear-block-binding', id: 'h1' });
});

test('the block list is copied by definition, so Array.prototype setters, frozen slots and species never act', () => {
  const op = setOp();
  const expected = { type: 'heading', id: 'h1', heading: 'Welcome', binding: { field: 'title' } };
  let calls = 0;
  /** @type {[PropertyDescriptor, string][]} */
  const slots = [
    [{ get: () => (calls++, { type: 'heading', id: 'ghost' }), set: () => void calls++ }, 'an accessor at index 0'],
    [{ value: 'x', writable: false }, 'a non-writable index 0'],
  ];
  for (const [slot, name] of slots) {
    const before = section();
    /** @type {any} */ let result;
    planted(Array.prototype, 0, slot, () => {
      try {
        result = applyBlockBinding(before, op);
      } catch (error) {
        result = error;
      }
    });
    assert.ok(!(result instanceof Error), `${name}: ${String(result)}`);
    assert.equal(calls, 0, `${name}: no inherited accessor runs`);
    assert.ok(Object.hasOwn(result.section.blocks, 0), name);
    assert.deepEqual(result.section.blocks[0], expected, name);
    assert.equal(result.section.blocks[1], before.blocks[1], name);
    assert.deepEqual(result.inverse, { op: 'clear-block-binding', id: 'h1' }, name);
  }
  let species = 0;
  /** @type {any} */ let result;
  planted(Array.prototype, 'constructor', { get: () => (species++, Array) }, () => {
    result = applyBlockBinding(section(), op);
  });
  assert.equal(species, 0, 'the result list is built without Array.prototype.constructor');
  assert.deepEqual(result.section.blocks[0], expected);
});

test('own keys are walked by index, so a throwing Array.prototype[Symbol.iterator] never runs', () => {
  let asked = 0;
  /** @type {any} */ let result;
  planted(Array.prototype, Symbol.iterator, { get() { asked++; throw new Error('iterator'); } }, () => {
    result = applyBlockBinding(section(), setOp());
  });
  assert.equal(asked, 0);
  assert.deepEqual(result.section.blocks[0].binding, { field: 'title' });
});

test('every test puts Array.prototype back as it found it, length included', () => {
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.getOwnPropertyNames(Array.prototype).filter((key) => /^\d+$/.test(key)).length, 0);
});
