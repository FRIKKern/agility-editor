// applyTastePreset reads the artifact as own data only, with built-ins taken at load: a replaced built-in or a
// polluted prototype never changes a copy, each object is described once per call however often it is met, a hostile
// or revoked proxy is refused with a fresh TypeError, and a list's length, nesting and size are bounded.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTastePreset, resolveTastePreset } from './taste-presets.js';

const ownKeys = Reflect.ownKeys, isFrozen = Object.isFrozen;

/** Runs `check` with `target[key]` replaced by `value`, and always puts the original back, with a list's length:
 * planting an index on Array.prototype raises its length, and deleting the index does not lower it again.
 * @param {any} target @param {PropertyKey} key @param {unknown} value @param {() => void} check */
function replaced(target, key, value, check) {
  const saved = Object.getOwnPropertyDescriptor(target, key);
  const length = Array.isArray(target) ? target.length : undefined;
  Object.defineProperty(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, configurable: true,
    writable: true }));
  try { check(); } finally {
    if (saved) Object.defineProperty(target, key, saved);
    else delete target[key];
    if (length !== undefined) target.length = length;
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(target, key), saved);
  if (length !== undefined) assert.equal(target.length, length);
}

const artifact = () => ({ surface: 'web', stage: 1, blocks: [{ id: 'a', type: 'text', text: 'Hi' }, { id: 'b' }],
  meta: JSON.parse('{"n":-0,"z":null,"ok":true,"__proto__":"authored"}') });
const expected = () => JSON.parse('{"blocks":[{"id":"a","type":"text","text":"Hi"},{"id":"b"}],'
  + '"meta":{"n":0,"z":null,"ok":true,"__proto__":"authored"},"stage":1,"surface":"web"}');

/** The valid and invalid artifacts every check below must still answer as before. */
function asBefore() {
  const { checkpoint, candidate } = applyTastePreset(artifact(), 'feature', 'web');
  assert.deepEqual(checkpoint, { stage: 1, ir: expected() });
  assert.deepEqual(candidate, { stage: 2, ir: expected(), recipe: resolveTastePreset('feature', 'web') });
  assert.equal(candidate.ir, checkpoint.ir);
  assert.deepEqual(ownKeys(candidate.ir), ['blocks', 'meta', 'stage', 'surface'], 'keys are sorted');
  assert.equal(Object.is(/** @type {any} */ (candidate.ir).meta.n, 0), true, '-0 is 0');
  for (const value of [checkpoint, candidate, candidate.ir, /** @type {any} */ (candidate.ir).blocks,
    /** @type {any} */ (candidate.ir).blocks[0]]) assert.equal(isFrozen(value), true);
  const cycle = { stage: 1, self: {} };
  cycle.self = cycle;
  assert.throws(() => applyTastePreset(cycle, 'feature', 'web'), /^TypeError: checkpoint\.self: expected acyclic/);
  const getter = { blocks: [{ get text() { throw new Error('a getter ran'); } }] };
  assert.throws(() => applyTastePreset(getter, 'feature', 'web'), /checkpoint\.blocks\.0: expected enumerable/);
  assert.throws(() => applyTastePreset({ list: [1, , 3] }, 'feature', 'web'), /checkpoint\.list: expected a dense/);
  assert.throws(() => applyTastePreset({ [Symbol('k')]: 1 }, 'feature', 'web'), /nonempty Stage 1 artifact/);
  assert.throws(() => applyTastePreset({ a: { [Symbol('k')]: 1 } }, 'feature', 'web'), /checkpoint\.a: expected str/);
  assert.throws(() => applyTastePreset({ stage: 2 }, 'feature', 'web'), /expected a Stage 1 artifact/);
  assert.throws(() => applyTastePreset({ surface: 'mail' }, 'feature', 'web'), /must use the same surface/);
  assert.equal(applyTastePreset({ surface: 'mail' }, 'feature', 'email').candidate.recipe.surface, 'email');
}

test('a built-in replaced after load changes no copy and no refusal', () => {
  asBefore();
  replaced(Object, 'keys', () => [], asBefore);
  replaced(Object, 'fromEntries', () => ({}), asBefore);
  replaced(Object, 'hasOwn', () => true, asBefore);
  replaced(Object, 'freeze', (/** @type {unknown} */ value) => value, asBefore);
  replaced(Object, 'getPrototypeOf', () => null, asBefore);
  replaced(Object, 'getOwnPropertyDescriptor', () => undefined, asBefore);
  replaced(Reflect, 'ownKeys', () => [], asBefore);
  replaced(Reflect, 'getOwnPropertyDescriptor', () => undefined, asBefore);
  replaced(Array, 'isArray', () => false, asBefore);
  replaced(Array, 'from', () => [], asBefore);
  replaced(Array.prototype, 'sort', function () { return this; }, asBefore);
  replaced(Array.prototype, 'map', () => [], asBefore);
  replaced(Array.prototype, 'some', () => false, asBefore);
  replaced(Number, 'isFinite', () => true, asBefore);
  replaced(Map.prototype, 'get', () => undefined, asBefore);
  replaced(Set.prototype, 'has', () => false, asBefore);
});

test('a polluted prototype supplies no key, item or iteration, and intercepts no write', () => {
  replaced(Array.prototype, Symbol.iterator, function* () {}, asBefore);
  replaced(Array.prototype, 1, 2, asBefore);
  replaced(Object.prototype, 'stage', 2, asBefore);
  replaced(Object.prototype, 'surface', 'tui', asBefore);
  const results = [];
  replaced(Object.prototype, 'set', () => { throw new Error('a planted setter ran'); }, () => {
    replaced(Object.prototype, 'get', () => 'planted', () => {
      results.push(applyTastePreset(artifact(), 'feature', 'web'));
    });
  });
  assert.deepEqual(results[0].checkpoint, { stage: 1, ir: expected() });
});

/** A proxy over `target` that counts each trap by kind and key. @param {object} target
 * @param {Record<string, number>} reads @param {string} name */
function counted(target, reads, name) {
  const note = (/** @type {string} */ kind) => { reads[`${name} ${kind}`] = (reads[`${name} ${kind}`] ?? 0) + 1; };
  return new Proxy(target, {
    getPrototypeOf: (t) => (note('proto'), Reflect.getPrototypeOf(t)),
    ownKeys: (t) => (note('keys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => (note(String(key)), Reflect.getOwnPropertyDescriptor(t, key)),
    get: (t, key, receiver) => (note(`get ${String(key)}`), Reflect.get(t, key, receiver)),
  });
}

test('each object and each of its keys is read once per call, even when the object is shared', () => {
  /** @type {Record<string, number>} */ const reads = Object.create(null);
  const shared = counted({ x: 1 }, reads, 'shared');
  const list = counted([shared, shared], reads, 'list');
  const root = counted({ stage: 1, a: shared, b: shared, list }, reads, 'root');
  const { candidate } = applyTastePreset(root, 'compact', 'web');
  assert.deepEqual(candidate.ir, { stage: 1, a: { x: 1 }, b: { x: 1 }, list: [{ x: 1 }, { x: 1 }] });
  assert.notEqual(/** @type {any} */ (candidate.ir).a, /** @type {any} */ (candidate.ir).b, 'each place its own copy');
  assert.deepEqual({ ...reads }, {
    'root proto': 1, 'root keys': 1, 'root stage': 1, 'root a': 1, 'root b': 1, 'root list': 1,
    'shared proto': 1, 'shared keys': 1, 'shared x': 1,
    'list proto': 1, 'list keys': 1, 'list length': 1, 'list 0': 1, 'list 1': 1,
  });
});

/** The one refusal a value a trap makes unreadable gets. @param {unknown} error */
const unreadable = (error) => Object.getPrototypeOf(error) === TypeError.prototype
  && /** @type {Error} */ (error).message === 'cannot be read as JSON data';

test('a hostile or revoked proxy is refused with a fresh TypeError, at the root or nested', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({ a: 1 }, {});
  revoke();
  const trap = () => { throw new Error('trap'); };
  const hostile = [revoked, new Proxy({ a: 1 }, { getPrototypeOf: trap }), new Proxy({ a: 1 }, { ownKeys: trap }),
    new Proxy({ a: 1 }, { getOwnPropertyDescriptor: trap }), new Proxy([], { getOwnPropertyDescriptor: trap })];
  for (const [index, value] of hostile.entries()) {
    if (index < 4) assert.throws(() => applyTastePreset(value, 'editorial', 'tui'), unreadable, `root ${index}`);
    assert.throws(() => applyTastePreset({ nested: [value] }, 'editorial', 'tui'), unreadable, `nested ${index}`);
  }
});

test('a list is its own data length from 0 to 65535', () => {
  const most = Array.from({ length: 65535 }, (_, i) => i);
  assert.equal(applyTastePreset({ most }, 'editorial', 'web').candidate.ir.most.length, 65535);
  assert.throws(() => applyTastePreset({ items: [...most, 65535] }, 'editorial', 'web'),
    /^TypeError: checkpoint\.items: expected a dense list$/);
  // A length the get trap answers is not the list's own: the descriptor's is.
  const lying = new Proxy(['one'], { get: (t, key, r) => key === 'length' ? 5 : Reflect.get(t, key, r) });
  assert.deepEqual(applyTastePreset({ lying }, 'editorial', 'web').candidate.ir, { lying: ['one'] });
});

test('nesting past 1024 levels and artifacts past 1,000,000 values are refused, not walked', () => {
  /** @param {number} levels */
  const chain = (levels) => {
    /** @type {any} */ let value = { stage: 1 };
    for (let i = 1; i < levels; i += 1) value = { c: value };
    return value;
  };
  assert.equal(applyTastePreset(chain(1024), 'editorial', 'web').checkpoint.stage, 1);
  assert.throws(() => applyTastePreset(chain(1025), 'editorial', 'web'),
    /^TypeError: checkpoint(\.c){1024}: expected JSON data at most 1024 levels deep$/);
  /** @type {any} */ let shared = { v: 1 };
  for (let i = 0; i < 20; i += 1) shared = { a: shared, b: shared };
  assert.throws(() => applyTastePreset(shared, 'editorial', 'web'), /: expected at most 1000000 values$/);
  /** @type {any} */ let small = { v: 1 };
  for (let i = 0; i < 8; i += 1) small = { a: small, b: small };
  const { ir } = applyTastePreset(small, 'editorial', 'web').checkpoint;
  assert.deepEqual(ir, JSON.parse(JSON.stringify(small)));
  assert.notEqual(/** @type {any} */ (ir).a, /** @type {any} */ (ir).b);
});
