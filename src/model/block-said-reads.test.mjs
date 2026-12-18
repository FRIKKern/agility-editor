// blockSaid and stepName read a block, a doc and fields as own enumerable data: no prototype, getter or proxy trap
// supplies words, a hole, a cycle or a list that is not one refuses the block, a throwing or revoked proxy is refused
// (its trap's error never escapes), a refused block is named by its own type alone and neither name throws, and
// built-ins replaced after load change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockSaid, stepName } from './block-said.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error;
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

test('a prototype supplies no words, to the block, its lists or the doc', () => {
  const said = patched([[Object.prototype, 'label', 'Planted']],
    () => [blockSaid({ type: 'divider', id: 'd' }), stepName({ type: 'divider', id: 'd' })]);
  const titled = patched([[Object.prototype, 'title', 'Planted']],
    () => [stepName(bound(), {}), stepName({ type: 'callout', id: 'c' }), blockSaid({ type: 'callout', id: 'c' })]);
  const holey = patched([[Array.prototype, 1, 'Planted']], () => {
    const items = ['a', , 'c'];
    return [blockSaid({ type: 'list', id: 'l', items }), stepName({ type: 'list', id: 'l', items })];
  });
  assert.deepEqual(said, ['Divider', 'Divider']);
  assert.deepEqual(titled, ['Heading “[title: no value yet]”', 'Callout', 'Callout']);
  assert.deepEqual(holey, ['List', 'List']);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 1), false);
});

test('an image with no child or content gets no alt or caption from Object.prototype, and no getter there runs', () => {
  let runs = 0;
  const image = () => [{ type: 'figure', id: 'f' }, { type: 'image', id: 'i', child: 'x', content: ['y'] }];
  const planted = patched([[Object.prototype, 'alt', 'Planted'], [Object.prototype, 'caption', 'Planted']],
    () => image().flatMap((block) => [blockSaid(block), stepName(block)]));
  assert.deepEqual(planted, ['Image', 'Image', 'Image', 'Image']);
  define(Object.prototype, 'alt', { configurable: true, get() { runs++; return 'Got'; } });
  try {
    const got = image().flatMap((block) => [blockSaid(block), stepName(block)]);
    assert.deepEqual(got, ['Image', 'Image', 'Image', 'Image']);
  } finally {
    delete (/** @type {any} */ (Object.prototype)).alt;
  }
  assert.equal(runs, 0);
  assert.equal(Object.hasOwn(Object.prototype, 'alt'), false);
  assert.equal(stepName({ type: 'figure', id: 'f', child: { alt: 'A triangle' } }), 'Image “A triangle”');
});

test('a refused block is named by the type read for its copy, never by a second read', () => {
  /** A proxy over a paragraph with a hole whose `type` reads 'paragraph' first and 'heading' after. */
  const flipping = () => {
    let reads = 0;
    const target = { type: 'paragraph', id: 'p', content: ['a', , 'c'] };
    return new Proxy(target, { getOwnPropertyDescriptor(t, key) {
      const d = Reflect.getOwnPropertyDescriptor(t, key);
      return key === 'type' && d && reads++ > 0 ? { ...d, value: 'heading' } : d;
    } });
  };
  assert.deepEqual([blockSaid(flipping()), stepName(flipping())], ['Paragraph', 'Paragraph']);
  const whole = () => {
    let reads = 0;
    return new Proxy({ type: 'paragraph', id: 'p', text: 'Hi' }, { getOwnPropertyDescriptor(t, key) {
      const d = Reflect.getOwnPropertyDescriptor(t, key);
      return key === 'type' && d && reads++ > 0 ? { ...d, value: 'heading' } : d;
    } });
  };
  assert.deepEqual([blockSaid(whole()), stepName(whole())], ['Paragraph: Hi', 'Paragraph “Hi”']);
});

test('a getter never runs and supplies nothing, in the block, its lists and the fields', () => {
  let runs = 0;
  const block = { type: 'heading', id: 'h', get heading() { runs++; return 'Got'; } };
  const list = { type: 'list', id: 'l', items: ['a'] };
  define(list.items, 0, { enumerable: true, get() { runs++; return 'Got'; } });
  const named = stepName(bound(), {}, [{ name: 'title', get title() { runs++; return 'Got'; } }]);
  assert.deepEqual([blockSaid(block), stepName(block)], ['Heading', 'Heading']);
  assert.deepEqual([blockSaid(list), stepName(list)], ['List', 'List']);
  assert.equal(named, 'Heading “[title: no value yet]”');
  const typed = { id: 't', text: 'Hi', get type() { runs++; return 'heading'; } };
  assert.deepEqual([blockSaid(typed), stepName(typed)], ['Hi', '“Hi”']);
  assert.equal(stepName(Object.defineProperty({}, 'type', { get() { runs++; throw trapError; } })), 'Block');
  assert.equal(runs, 0);
});

test('a proxy\'s get trap supplies nothing; a throwing or revoked one is refused and its error never escapes', () => {
  const lying = new Proxy({ type: 'divider', id: 'd' }, {
    get: (target, key) => (key === 'label' ? 'Lie' : /** @type {any} */ (target)[key]),
  });
  assert.deepEqual([blockSaid(/** @type {any} */ (lying)), stepName(lying)], ['Divider', 'Divider']);
  for (const bad of [thrower(), revoked()]) {
    assert.equal(blockSaid(bad), 'Block');
    assert.equal(blockSaid({ type: 'heading', id: 'h', heading: bad }), 'Heading');
    assert.equal(blockSaid({ type: 'list', id: 'l', items: ['a', bad] }), 'List');
    assert.equal(stepName(bad), 'Block');
    assert.equal(stepName({ type: 'heading', id: 'h', heading: 'x', items: bad }), 'Heading');
    assert.equal(stepName(bound(), bad), 'Heading');
    assert.equal(stepName(bound(), {}, bad), 'Heading');
  }
});

test('a hole, a cycle, a list whose keys miss its length, a deep nest or no object refuses the block', () => {
  const keyless = new Proxy(['a', 'b'], { ownKeys: () => ['length'] });
  assert.equal(blockSaid({ type: 'list', id: 'l', items: keyless }), 'List');
  const short = new Proxy(['a', 'b'], { getOwnPropertyDescriptor(target, key) {
    const d = /** @type {PropertyDescriptor} */ (Reflect.getOwnPropertyDescriptor(target, key));
    return key === 'length' ? { ...d, value: 1 } : d;
  } });
  const keyed = Object.assign(['a'], { extra: 'b' });
  for (const items of [short, keyed]) {
    assert.deepEqual([blockSaid({ type: 'list', id: 'l', items }), stepName({ type: 'list', id: 'l', items })],
      ['List', 'List']);
  }
  const self = /** @type {any} */ ({ type: 'heading', id: 'h', heading: 'Hi' });
  self.self = self;
  const looped = /** @type {any} */ ({ type: 'list', id: 'l', items: ['a'] });
  looped.items.push(looped.items);
  for (const block of [self, looped]) {
    const type = block.type === 'list' ? 'List' : 'Heading';
    assert.deepEqual([blockSaid(block), stepName(block)], [type, type]);
  }
  const doc = /** @type {any} */ ({ title: 'Harbour' });
  doc.doc = doc;
  assert.equal(stepName(bound(), doc), 'Heading');
  /** @type {any} */ let deep = { end: true };
  for (let i = 0; i < 80; i++) deep = { deep };
  assert.equal(blockSaid({ type: 'heading', id: 'h', heading: 'Hi', deep }), 'Heading');
  const shared = { note: 'kept' };
  assert.equal(blockSaid({ type: 'heading', id: 'h', heading: 'Hi', a: shared, b: [shared, shared] }), 'Heading: Hi');
  for (const block of [null, 'heading', ['heading']]) assert.equal(blockSaid(/** @type {any} */ (block)), 'Block');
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
    return [blockSaid(block), stepName(block), blockSaid(revoked()), stepName(revoked())];
  });
  assert.deepEqual(got, ['Heading: Welcome', 'Heading “Welcome”', 'Block', 'Block']);
  assert.equal(runs, 0);
});
