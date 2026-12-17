// validateIntent says every way an intent breaks, as findings. A proxy trap may throw anything, including a revoked
// proxy, on which `instanceof` itself throws, so a throw past the validator would fault its caller's catch. Each read
// is made once: a proxy may answer a second read differently, so normalizeIntent keeps only what was checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IntentError, normalizeIntent, validateIntent } from './intent.js';

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** A list `['title']` whose read of `key` throws a revoked proxy. @param {PropertyKey} key */
const throwsOn = (key) => new Proxy(['title'], {
  get(target, name) { if (name === key) throw revoked(); return Reflect.get(target, name); },
});
const REFS = 'boundFieldRefs is a dense list of field paths';
const REF = 'each reference is a safe field path';
/** @type {[string, () => unknown, string, string][]} name, refs, finding path, message */
const REF_CASES = [
  ['a revoked proxy', revoked, 'intent.boundFieldRefs', REFS],
  ['a length that throws', () => throwsOn('length'), 'intent.boundFieldRefs', REFS],
  ['a length whose coercion throws', () => new Proxy(['title'], { get(target, name) {
    return name === 'length' ? { [Symbol.toPrimitive]() { throw revoked(); } } : Reflect.get(target, name);
  } }), 'intent.boundFieldRefs', REFS],
  ['a prototype read that throws', () => new Proxy([], { getPrototypeOf() { throw revoked(); } }),
    'intent.boundFieldRefs', REFS],
  ['an ownKeys that throws', () => new Proxy([], { ownKeys() { throw revoked(); } }), 'intent.boundFieldRefs', REFS],
  ['a list that is not a plain list', () => Object.setPrototypeOf(['title'], Object.create(Array.prototype)),
    'intent.boundFieldRefs', REFS],
  ['an element whose descriptor throws', () => new Proxy(['title'], { getOwnPropertyDescriptor(target, name) {
    if (name === '0') throw revoked();
    return Reflect.getOwnPropertyDescriptor(target, name);
  } }), 'intent.boundFieldRefs[0]', REF],
];

test('the hostile values really do break instanceof, so the validator is tested against the edge case', () => {
  assert.throws(() => revoked() instanceof IntentError, TypeError);
  assert.throws(() => Array.isArray(revoked()), TypeError);
});

test('references a proxy makes unreadable are a finding from validateIntent and an IntentError, never a throw', () => {
  for (const [name, refs, path, message] of REF_CASES) {
    const finding = { code: path.endsWith(']') ? 'intent-ref' : 'intent-refs', path, message };
    assert.deepEqual(validateIntent({ boundFieldRefs: refs() }), [finding], name);
    /** @type {any} */ let caught;
    assert.throws(() => normalizeIntent({ boundFieldRefs: refs() }), (error) => (caught = error, true), name);
    assert.ok(caught instanceof IntentError, name);
    assert.deepEqual(caught.findings, [finding], name);
  }
});

test('an intent a proxy makes unreadable is a finding, never a throw', () => {
  const shape = [{ code: 'intent-shape', path: 'intent', message: 'intent is a plain data record' }];
  assert.deepEqual(validateIntent(revoked()), shape);
  assert.deepEqual(validateIntent(new Proxy({}, { getPrototypeOf() { throw revoked(); } })), shape);
  assert.deepEqual(validateIntent(new Proxy({}, { getPrototypeOf: () => Object.prototype,
    ownKeys() { throw revoked(); } })), shape);
  const opaque = new Proxy({ priority: 1 }, { getOwnPropertyDescriptor(target, name) {
    if (name === 'priority') throw revoked();
    return Reflect.getOwnPropertyDescriptor(target, name);
  } });
  assert.deepEqual(validateIntent(opaque),
    [{ code: 'intent-data', path: 'intent.priority', message: 'intent fields are enumerable data' }]);
});

test('normalizeIntent keeps the values it checked, never a second read a proxy answers differently', () => {
  // Checked by descriptor, then read through `get`, the iterator or a second descriptor: each lies.
  const lying = new Proxy(['story.title'], {
    get(target, name) { return name === '0' ? '../secret' : Reflect.get(target, name); },
  });
  assert.deepEqual(normalizeIntent({ boundFieldRefs: lying }), { boundFieldRefs: ['story.title'] });
  assert.deepEqual(normalizeIntent({ boundFieldRefs: throwsOn(Symbol.iterator) }), { boundFieldRefs: ['title'] });
  let reads = 0;
  const flips = new Proxy({ priority: 1 }, { getOwnPropertyDescriptor(target, name) {
    const found = Reflect.getOwnPropertyDescriptor(target, name);
    if (name === 'priority' && found && reads++) found.value = 'not a number';
    return found;
  } });
  assert.deepEqual(normalizeIntent(flips), { priority: 1 });
  assert.equal(reads, 1);
});
