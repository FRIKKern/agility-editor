import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCopyStress as evaluateTyped, synthesizeCopyStressVariants as synthesizeTyped } from './copy-stress.js';
import { DEPTH, STEPS } from './copy-stress-read.js';

// Callers here hand in data of any shape, so both are taken with their arguments unknown.
/** @type {(section: unknown, options?: unknown) => ReturnType<typeof evaluateTyped>} */
const evaluateCopyStress = /** @type {never} */ (evaluateTyped);
/** @type {(section: unknown, options?: unknown) => ReturnType<typeof synthesizeTyped>} */
const synthesizeCopyStressVariants = /** @type {never} */ (synthesizeTyped);
/** @typedef {Record<PropertyKey, unknown>} Data */

/** @param {unknown[]} blocks @param {object} [extra] @returns {{ blocks: Data[] } & Data} */
const section = (blocks, extra = {}) => ({ type: 'section', id: 's', blocks, ...extra });
const plain = () => section([{ id: 'h', type: 'heading', text: 'One two three' },
  { id: 'cards', type: 'cards', items: [{ id: 'c', slots: { title: 'Card', body: 'Words' } }] }]);
/** @param {() => unknown} run */
const refused = (run) => assert.throws(run, (error) => error instanceof TypeError
  && /^copy stress reads plain data: /.test(/** @type {Error} */ (error).message));

test('a getter, a setter, a symbol key or a hidden key in the section or options is refused and never run', () => {
  let ran = 0;
  const getter = plain();
  Object.defineProperty(getter.blocks[0], 'text', { enumerable: true, get: () => ran++ });
  const symbol = plain();
  symbol.blocks[0][Symbol('x')] = 1;
  const hidden = plain();
  Object.defineProperty(hidden, 'note', { value: 1, enumerable: false });
  const doc = {};
  Object.defineProperty(doc, 'article', { enumerable: true, get: () => ran++ });
  for (const run of [synthesizeCopyStressVariants, evaluateCopyStress]) {
    refused(() => run(getter));
    refused(() => run(symbol));
    refused(() => run(hidden));
    refused(() => run(plain(), { doc }));
    refused(() => run(plain(), { get doc() { return ran++; } }));
  }
  assert.equal(ran, 0);
});

test('a callable is refused before any of its keys or traps is read', () => {
  let traps = 0;
  const spy = new Proxy(() => 'x', new Proxy({}, { get: () => () => { traps++; throw new Error('trap'); } }));
  const data = plain();
  data.blocks[0].text = spy;
  refused(() => evaluateCopyStress(data));
  refused(() => synthesizeCopyStressVariants(plain(), { doc: { a: spy } }));
  refused(() => synthesizeCopyStressVariants(plain(), spy));
  assert.equal(traps, 0);
});

test('a trap that throws is refused as data: its error is not passed on and no trap runs after it', () => {
  const calls = [];
  const block = new Proxy({ id: 'h', type: 'heading' }, {
    ownKeys: () => { calls.push('ownKeys'); throw new Error('planted'); },
    getOwnPropertyDescriptor: (/** @type {object} */ target, /** @type {PropertyKey} */ key) => {
      calls.push('describe');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  refused(() => evaluateCopyStress(section([block])));
  assert.deepEqual(calls, ['ownKeys']);
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  refused(() => synthesizeCopyStressVariants(section([proxy])));
});

test('each object is read once per call: six variants and the Web, Mail and Terminal plans share one read', () => {
  /** @type {string[]} */ const reads = [];
  const handler = {
    ownKeys: (/** @type {object} */ target) => { reads.push('keys'); return Reflect.ownKeys(target); },
    getOwnPropertyDescriptor: (/** @type {object} */ target, /** @type {PropertyKey} */ key) => {
      reads.push(String(key));
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  };
  const block = new Proxy({ id: 'h', type: 'heading', text: 'One two' }, handler);
  const result = evaluateCopyStress(section([block]), { surfaces: 'mail' });
  assert.equal(result.variants.length, 6);
  assert.deepEqual(reads, ['keys', 'id', 'type', 'text']);
  synthesizeCopyStressVariants(section([block]));
  assert.deepEqual(reads, ['keys', 'id', 'type', 'text', 'keys', 'id', 'type', 'text']);
  const first = result.variants[0].section.blocks[0], second = result.variants[1].section.blocks[0];
  assert.notEqual(first, second);
});

test('planted prototype members and replaced built-ins change no variant and no Web or Mail report', () => {
  const options = { surfaces: ['web', 'mail'] };
  const expected = evaluateCopyStress(plain(), options);
  /** @type {[Data, PropertyKey][]} */ const slots = /** @type {never} */ ([[Array.prototype, 'map'],
    [Array.prototype, Symbol.iterator], [Array.prototype, 'push'], [Reflect, 'apply'], [Reflect, 'ownKeys'],
    [Object, 'hasOwn'], [Map.prototype, 'get'], [RegExp.prototype, 'exec'], [Intl.Segmenter.prototype, 'segment'],
    [Math, 'ceil'], [Math, 'max'], [Math, 'min']]);
  const saved = slots.map(([owner, key]) => /** @type {const} */ ([owner, key, owner[key]]));
  const boom = () => { throw new Error('planted'); };
  const planted = ['alt', 'caption', 'layout', 'heading', 'binding'];
  let result;
  // Indexed loops below, since a planted iterator would stop a for-of.
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, { configurable: true, set: boom, get: () => 'planted' });
    }
    Object.defineProperty(Array.prototype, '1', { configurable: true, set: boom, get: () => 'planted' });
    for (let i = 0; i < saved.length; i++) saved[i][0][saved[i][1]] = boom;
    result = evaluateCopyStress(plain(), options);
  } finally {
    for (let i = 0; i < saved.length; i++) saved[i][0][saved[i][1]] = saved[i][2];
    for (const key of planted) delete (/** @type {Data} */ (Object.prototype))[key];
    delete (/** @type {Data} */ (/** @type {unknown} */ (Array.prototype)))[1];
  }
  assert.deepEqual(result, expected);
});

test('a list keeps its holes, trailing ones too, and a list key that is no index is refused', () => {
  // eslint-disable-next-line no-sparse-arrays
  const items = [{ id: 'a', slots: { title: 'A' } }, , { id: 'b', slots: { title: 'B' } }, , ];
  const [variant] = synthesizeCopyStressVariants(section([{ id: 'c', type: 'cards', items }]));
  const copy = variant.section.blocks[0].items;
  assert.equal(copy.length, 4);
  assert.deepEqual(Object.keys(copy), ['0', '2']);
  const named = /** @type {unknown[] & Data} */ ([{ id: 'h', type: 'heading' }]);
  named.extra = 1;
  refused(() => evaluateCopyStress(section(named)));
});

test('a cycle, data nested past DEPTH and shared data past STEPS are refused, lengths counted on every walk', () => {
  const cycle = plain();
  cycle.blocks[0].self = cycle.blocks[0];
  refused(() => evaluateCopyStress(cycle));
  /** @type {unknown} */ let deep = 'x';
  for (let i = 0; i < DEPTH; i++) deep = [deep];
  refused(() => synthesizeCopyStressVariants(section([{ id: 'h', type: 'heading', text: deep }])));
  /** @type {unknown} */ let shallow = 'x';
  for (let i = 0; i < DEPTH / 2 - 4; i++) shallow = [shallow];
  assert.equal(synthesizeCopyStressVariants(section([{ id: 'h', type: 'heading', text: shallow }])).length, 6);
  /** @type {unknown} */ let shared = ['x'];
  for (let i = 0; i < 24; i++) shared = [shared, shared];
  assert.ok(2 ** 24 > STEPS);
  refused(() => evaluateCopyStress(section([{ id: 'h', type: 'heading', text: 'x', extra: shared }])));
});

test('a prototype other than Object\'s or Array\'s is refused; a record with none reads as a plain one', () => {
  refused(() => evaluateCopyStress(section([{ id: 'h', type: 'heading', text: new Date(0) }])));
  refused(() => synthesizeCopyStressVariants(section([Object.assign(Object.create({ text: 'x' }), { id: 'h' })])));
  const bare = Object.assign(Object.create(null), { id: 'h', type: 'heading', text: 'One' });
  assert.deepEqual(evaluateCopyStress(section([bare])), evaluateCopyStress(section([{ ...bare }])));
});

test('refusals and other errors keep their kinds, and each call refuses with its own fresh error', () => {
  const getter = plain();
  Object.defineProperty(getter, 'id', { enumerable: true, get: () => 's' });
  /** @type {unknown[]} */ const errors = [];
  for (let i = 0; i < 2; i++) {
    try {
      evaluateCopyStress(getter);
    } catch (error) {
      errors.push(error);
    }
  }
  assert.equal(errors.length, 2);
  assert.notEqual(errors[0], errors[1]);
  assert.ok(errors.every((error) => Object.getPrototypeOf(error) === TypeError.prototype));
  assert.throws(() => evaluateCopyStress(plain(), { surfaces: ['web', 'nope'] }), RangeError);
  assert.throws(() => evaluateCopyStress(plain(), null), TypeError);
  refused(() => synthesizeCopyStressVariants(plain(), { doc: { at: Symbol('x') } }));
  assert.throws(() => synthesizeCopyStressVariants(undefined), TypeError);
});

const bound = () => section([{ id: 'h', type: 'heading', binding: { field: 'a.title' } },
  { id: 'p', type: 'paragraph', binding: { field: 'a.body' } }, { id: 'l', type: 'link', binding: { field: 'a.href' } },
  { id: 'i', type: 'image', binding: { field: 'a.image' } }]);
const doc = () => ({ a: { title: 'Live title', body: 'Live body', href: '/live', image: { src: '/i', alt: 'Alt' } } });

test('bound blocks are projected with no prototype setter, Object.hasOwn or Array.prototype.reduce of the page', () => {
  const options = { doc: doc(), surfaces: ['web', 'mail'] };
  const expected = evaluateCopyStress(bound(), options);
  assert.match(String(expected.variants[0].section.blocks[0].text), /^Live title/u);
  const keys = ['text', 'heading', 'src', 'alt', 'href', 'content'], hasOwn = Object.hasOwn;
  const reduce = Array.prototype.reduce;
  let ran = 0;
  let result;
  try {
    for (const key of keys) {
      Object.defineProperty(Object.prototype, key, { configurable: true, set: () => { ran++; }, get: () => undefined });
    }
    Object.hasOwn = Array.prototype.reduce = () => { throw new Error('planted'); };
    result = evaluateCopyStress(bound(), options);
  } finally {
    Object.hasOwn = hasOwn;
    Array.prototype.reduce = reduce;
    for (const key of keys) delete (/** @type {Data} */ (Object.prototype))[key];
  }
  assert.equal(ran, 0);
  assert.deepEqual(result, expected);
});

test('a binding whose live value binds itself again is refused, never run past the stack', () => {
  const loop = { x: { type: 'heading', binding: { field: 'x' } } };
  const input = () => section([{ id: 'h', type: 'callout', binding: { field: 'x' } }]);
  refused(() => evaluateCopyStress(input(), { doc: loop, surfaces: 'mail' }));
  refused(() => synthesizeCopyStressVariants(input(), { doc: loop }));
});

test('lengthened text is charged to the call, and so is a sparse list where a hole costs a line', () => {
  const long = 'a'.repeat(STEPS + 1);
  refused(() => synthesizeCopyStressVariants(section([{ id: 'h', type: 'heading', text: long }])));
  refused(() => evaluateCopyStress(section([{ id: 'h', type: 'heading', text: long }]), { surfaces: 'mail' }));
  const items = [];
  items[2 ** 32 - 2] = { id: 'c', slots: { title: 'Last' } };
  const started = Date.now();
  const result = evaluateCopyStress(section([{ id: 'k', type: 'cards', items }]), { surfaces: 'mail' });
  assert.equal(result.variants[0].section.blocks[0].items.length, 2 ** 32 - 1);
  assert.ok(Date.now() - started < 5000);
  const content = [];
  content[STEPS] = { type: 'text', text: 'Run' };
  refused(() => evaluateCopyStress(section([{ id: 'r', type: 'rich-text', text: { type: 'doc', content } }]),
    { surfaces: 'mail' }));
});
