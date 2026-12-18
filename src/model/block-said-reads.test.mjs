// blockSaid and stepName read a block, a doc and fields as own enumerable data: no prototype, getter or proxy trap
// supplies words, a hole, a cycle or a list that is not one refuses the block, a throwing or revoked proxy is refused
// with a fresh TypeError (never the trap's), and built-ins replaced after load change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockSaid, stepName } from './block-said.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error, SavedTypeError = TypeError;
const bound = () => ({ type: 'heading', id: 'h', heading: '', binding: { field: 'title' } });

/** Runs `fn` with each [obj, key, value] set, then puts back what was there, an array's length too.
 * @param {[any, PropertyKey, unknown][]} list @param {() => any} fn @returns {any} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const obj = list[0][0], key = list[0][1], value = list[0][2];
  const was = describe(obj, key), length = isArray(obj) ? describe(obj, 'length') : undefined;
  define(obj, key, { value, writable: true, configurable: true });
  try {
    return patched(list.slice(1), fn);
  } finally {
    if (was) define(obj, key, was);
    else delete obj[key];
    if (length) define(obj, 'length', length);
  }
}

const trapError = new SavedError('trap');
const thrower = () => /** @type {any} */ (new Proxy({}, {
  get() { throw trapError; },
  getOwnPropertyDescriptor() { throw trapError; },
  ownKeys() { throw trapError; },
  getPrototypeOf() { throw trapError; },
}));
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return /** @type {any} */ (r.proxy); };

/** A fresh TypeError from this module with `message`, never the trap's. @param {string} message */
const ours = (message) => (/** @type {any} */ error) => error !== trapError && error instanceof SavedTypeError
  && error.message === `a block is read as plain data: ${message}`;

test('a prototype supplies no words, to the block, its lists or the doc', () => {
  const said = patched([[Object.prototype, 'label', 'Planted']],
    () => [blockSaid({ type: 'divider', id: 'd' }), stepName({ type: 'divider', id: 'd' })]);
  const titled = patched([[Object.prototype, 'title', 'Planted']],
    () => [stepName(bound(), {}), stepName({ type: 'callout', id: 'c' }), blockSaid({ type: 'callout', id: 'c' })]);
  const holey = patched([[Array.prototype, 1, 'Planted']], () => {
    assert.throws(() => blockSaid({ type: 'list', id: 'l', items: ['a', , 'c'] }), ours('a list has a hole'));
    return stepName({ type: 'list', id: 'l', items: ['a', , 'c'] });
  });
  assert.deepEqual(said, ['Divider', 'Divider']);
  assert.deepEqual(titled, ['Heading “[title: no value yet]”', 'Callout', 'Callout']);
  assert.equal(holey, 'List');
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 1), false);
});

test('a getter never runs and supplies nothing, in the block, its lists and the fields', () => {
  let runs = 0;
  const block = { type: 'heading', id: 'h', get heading() { runs++; return 'Got'; } };
  const list = { type: 'list', id: 'l', items: ['a'] };
  define(list.items, 0, { enumerable: true, get() { runs++; return 'Got'; } });
  const named = stepName(bound(), {}, [{ name: 'title', get title() { runs++; return 'Got'; } }]);
  assert.deepEqual([blockSaid(block), stepName(block)], ['Heading', 'Heading']);
  assert.throws(() => blockSaid(list), ours('a list item is not data'));
  assert.equal(stepName(list), 'List');
  assert.equal(named, 'Heading “[title: no value yet]”');
  const typed = { id: 't', text: 'Hi', get type() { runs++; return 'heading'; } };
  assert.deepEqual([blockSaid(typed), stepName(typed)], ['Hi', '“Hi”']);
  assert.equal(stepName(Object.defineProperty({}, 'type', { get() { runs++; throw trapError; } })), 'Block');
  assert.equal(runs, 0);
});

test('a proxy\'s get trap supplies nothing; a throwing or revoked one is refused with a fresh TypeError', () => {
  const lying = new Proxy({ type: 'divider', id: 'd' }, {
    get: (target, key) => (key === 'label' ? 'Lie' : /** @type {any} */ (target)[key]),
  });
  assert.deepEqual([blockSaid(/** @type {any} */ (lying)), stepName(lying)], ['Divider', 'Divider']);
  for (const bad of [thrower(), revoked()]) {
    assert.throws(() => blockSaid(bad), ours('it cannot be read'));
    assert.throws(() => blockSaid({ type: 'heading', id: 'h', heading: bad }), ours('it cannot be read'));
    assert.throws(() => blockSaid({ type: 'list', id: 'l', items: ['a', bad] }), ours('it cannot be read'));
    assert.equal(stepName(bad), 'Block');
    assert.equal(stepName({ type: 'heading', id: 'h', heading: 'x', items: bad }), 'Heading');
    assert.equal(stepName(bound(), bad), 'Heading');
    assert.equal(stepName(bound(), {}, bad), 'Heading');
  }
});

test('a hole, a cycle, a list whose keys miss its length, a deep nest or no object refuses the block', () => {
  const keyless = new Proxy(['a', 'b'], { ownKeys: () => ['length'] });
  assert.throws(() => blockSaid({ type: 'list', id: 'l', items: keyless }), ours('a list has a hole'));
  const short = new Proxy(['a', 'b'], { getOwnPropertyDescriptor(target, key) {
    const d = /** @type {PropertyDescriptor} */ (Reflect.getOwnPropertyDescriptor(target, key));
    return key === 'length' ? { ...d, value: 1 } : d;
  } });
  const keyed = Object.assign(['a'], { extra: 'b' });
  for (const items of [short, keyed]) {
    assert.throws(() => blockSaid({ type: 'list', id: 'l', items }), ours('a list has a key that is not an item'));
  }
  assert.equal(stepName({ type: 'list', id: 'l', items: short }), 'List');
  const self = /** @type {any} */ ({ type: 'heading', id: 'h', heading: 'Hi' });
  self.self = self;
  const looped = /** @type {any} */ ({ type: 'list', id: 'l', items: ['a'] });
  looped.items.push(looped.items);
  for (const block of [self, looped]) {
    assert.throws(() => blockSaid(block), ours('a block holds itself'));
    assert.equal(stepName(block), block.type === 'list' ? 'List' : 'Heading');
  }
  const doc = /** @type {any} */ ({ title: 'Harbour' });
  doc.doc = doc;
  assert.equal(stepName(bound(), doc), 'Heading');
  /** @type {any} */ let deep = { end: true };
  for (let i = 0; i < 80; i++) deep = { deep };
  assert.throws(() => blockSaid({ type: 'heading', id: 'h', heading: 'Hi', deep }),
    ours('a block nests too deep or holds too much'));
  const shared = { note: 'kept' };
  assert.equal(blockSaid({ type: 'heading', id: 'h', heading: 'Hi', a: shared, b: [shared, shared] }), 'Heading: Hi');
  for (const block of [null, 'heading', ['heading']]) {
    assert.throws(() => blockSaid(/** @type {any} */ (block)), (/** @type {any} */ e) => e instanceof SavedTypeError
      && e.message === 'a block is an object');
  }
});

test('built-ins replaced after load change nothing', () => {
  let runs = 0;
  const block = { type: 'heading', id: 'h', heading: 'Welcome', get label() { runs++; return 'Got'; } };
  const boom = () => { throw new SavedError('tampered'); };
  const forged = () => ({ value: 'Forged', enumerable: true, writable: true, configurable: true });
  const got = patched([[Reflect, 'getOwnPropertyDescriptor', forged], [Reflect, 'ownKeys', () => ['label']],
    [Reflect, 'defineProperty', () => false], [Reflect, 'construct', boom], [Reflect, 'apply', boom],
    [Number, 'isSafeInteger', () => false], [Object, 'hasOwn', () => true], [globalThis, 'Map', boom],
    [globalThis, 'WeakSet', boom], [globalThis, 'TypeError', function Fake() { return { message: 'fake' }; }],
    [Map.prototype, 'has', () => true], [Map.prototype, 'set', boom], [Map.prototype, 'delete', boom],
    [WeakSet.prototype, 'add', boom], [WeakSet.prototype, 'has', () => false]], () => {
    /** @type {unknown} */ let refusedWith;
    try {
      blockSaid(revoked());
    } catch (error) {
      refusedWith = ours('it cannot be read')(error);
    }
    return [blockSaid(block), stepName(block), stepName(revoked()), refusedWith];
  });
  assert.deepEqual(got, ['Heading: Welcome', 'Heading “Welcome”', 'Block', true]);
  assert.equal(runs, 0);
});
