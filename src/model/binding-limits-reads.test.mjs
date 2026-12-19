// Every binding export reads all its arguments once per call, through one memo, as own data, with built-ins taken at
// load: lying lists and callable proxies are refused before a trap or an item read runs, and a huge or deep input,
// memo hits included, stops on the call's own budget.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './binding-read.js';
import { acceptsFieldValue, bindingFinding, projectBlock, projectSectionWithDoc, resolveBlockValue, validateBindings }
  from './binding.js';

/** @type {import('./binding.js').DocSchema} */
const schema = { type: 'page', fields: [{ name: 'hero.title', type: 'string', title: 'Heading' },
  { name: 'body', type: 'portableDoc', title: 'Body' }, { name: 'list', type: 'string', title: 'List' }] };
const heading = (binding) => ({ type: 'heading', id: 'h', heading: 'Local', binding });
const codes = (section, doc = {}, s = schema) => validateBindings(section, doc, s).map(({ code }) => code);

/** A proxy over `target` that tallies every trap it runs, by trap and key, into `counts`. */
function counted(target, counts, name) {
  const tally = (key) => { counts.set(`${name} ${key}`, (counts.get(`${name} ${key}`) ?? 0) + 1); };
  return new Proxy(target, {
    ownKeys: (t) => { tally('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => {
      tally(`describe:${String(k)}`);
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    get: (t, k, r) => { tally(`get:${String(k)}`); return Reflect.get(t, k, r); },
    has: (t, k) => { tally(`has:${String(k)}`); return Reflect.has(t, k); },
    getPrototypeOf: (t) => { tally('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
}

test('each object is read once per call across every argument, and a failed read is cached too', () => {
  const counts = new Map();
  const binding = counted({ field: 'hero.title' }, counts, 'binding');
  const block = counted(heading(binding), counts, 'block');
  const hero = counted({ title: 'Live' }, counts, 'hero');
  const fields = counted([...schema.fields], counts, 'fields');
  const section = { blocks: counted([block, block, block], counts, 'blocks') };
  assert.deepEqual(codes(section, { hero }, { type: 'page', fields }), []);
  for (const [name, count] of counts) {
    assert.ok(!/ (get|has):/.test(name), `${name} ran`);
    assert.equal(count, 1, name);
  }
  let throws = 0;
  const broken = new Proxy({}, { ownKeys() { throws++; throw new Error('trap'); } });
  assert.deepEqual(codes({ blocks: [broken, broken, broken] }), ['binding-path', 'binding-path', 'binding-path']);
  assert.equal(throws, 1);
  throws = 0;
  assert.equal(projectSectionWithDoc({ blocks: [heading({ field: 'hero.title' })] }, { hero: broken }).blocks[0]
    .heading, 'Local');
  assert.equal(throws, 1);
});

test('a path or input with no prototype never throws, and an own undefined differs from a missing key', () => {
  const path = Object.create(null);
  assert.equal(bindingFinding(heading({}), schema, path)?.path, '.field');
  const bare = (value) => Object.assign(Object.create(null), value);
  const block = bare({ type: 'heading', id: 'h', heading: 'Local', extra: undefined,
    binding: bare({ field: 'hero.title' }) });
  const doc = bare({ hero: bare({ title: 'Live' }) });
  assert.deepEqual(codes(bare({ blocks: [block] }), doc, bare({ fields: [bare(schema.fields[0])] })), []);
  assert.equal(resolveBlockValue(block, doc), 'Live');
  const projected = projectBlock(block, doc);
  assert.equal(projected.heading, 'Live');
  assert.ok(Object.hasOwn(projected, 'extra'));
  assert.equal(Object.hasOwn(projected, 'missing'), false);
  assert.deepEqual(codes({ blocks: [heading(undefined)] }), []);
});

test('a lying list is refused before any item is described, and Array.prototype never fills a hole', () => {
  const counts = new Map();
  const lying = (keys) => counted(new Proxy([heading({ field: 'nope' })], { ownKeys: () => keys }), counts, 'list');
  for (const keys of [['0', 'length', 'extra'], ['0', '5', 'length'], ['0']]) {
    counts.clear();
    assert.deepEqual(codes({ blocks: lying(keys) }), []);
    assert.equal(counts.get('list describe:0'), undefined, `${keys}`);
  }
  const huge = { value: 2 ** 32, writable: true, enumerable: false, configurable: false };
  const long = new Proxy([heading({ field: 'nope' })], {
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? huge : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.deepEqual(codes({ blocks: long }), []);
  let fired = 0;
  const planted = { configurable: true, get() { fired++; return heading({ field: 'x' }); } };
  Object.defineProperty(Array.prototype, '1', planted);
  try {
    assert.deepEqual(codes({ blocks: [heading({ field: 'nope' }), , ] }), []);
    assert.equal(projectBlock(heading({ field: 'body' }), { body: [1, , 3] }).content, undefined);
    assert.equal(acceptsFieldValue('portableDoc', { blocks: [1, , 3] }), false);
  } finally {
    delete Array.prototype[1];
  }
  assert.equal(fired, 0);
});

test('a callable proxy is refused before any of its traps runs, with the code of where it sits', () => {
  const ran = { traps: 0 }, traps = {};
  for (const name of ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'get', 'has', 'apply', 'isExtensible']) {
    traps[name] = () => { ran.traps++; return undefined; };
  }
  /** @returns {never} */
  const callable = () => /** @type {never} */ (/** @type {unknown} */ (new Proxy(function target() {}, traps)));
  assert.deepEqual(codes({ blocks: [heading(callable())] }), ['binding-path']);
  const bound = { blocks: [heading({ field: 'hero.title' })] };
  assert.deepEqual(codes(bound, {}, { type: 'page', fields: callable() }), ['binding-field']);
  assert.deepEqual(codes(callable()), []);
  assert.deepEqual(codes({ blocks: callable() }), []);
  assert.deepEqual(codes({ blocks: [callable()] }), []);
  const fn = callable();
  assert.equal(projectBlock(fn, {}), fn);
  assert.equal(resolveBlockValue(heading({ field: 'hero.title' }), { hero: callable() }), 'Local');
  assert.equal(projectBlock(heading({ field: 'body' }), { body: callable() }).heading, 'Local');
  assert.equal(acceptsFieldValue('image', callable()), false);
  assert.equal(ran.traps, 0);
});

/** A section of `count` blocks, all one shared block, bound to the last of many schema fields. */
function shared(count) {
  const string = /** @type {const} */ ('string');
  const fields = Array.from({ length: 40 }, (_, i) => ({ name: `f${i}`, type: string, title: 'F' }));
  const block = heading({ field: 'f39' });
  const typed = /** @type {import('./binding.js').DocSchema} */ ({ type: 'page', fields });
  return { section: { blocks: Array(count).fill(block) }, schema: typed };
}

/** A list of two of the same list, `levels` deep, around an empty record: 3 own keys a level, 2^levels paths. */
function doubled(levels) {
  let value = /** @type {unknown} */ ({});
  for (let i = 0; i < levels; i++) value = [value, value];
  return value;
}

test('memo hits alone push a call over its own budget, and the next call starts afresh', () => {
  const small = shared(10), big = shared(4000);
  // Fresh keys, descriptors and primitives stay far under the budget: the list, one block and one schema.
  assert.ok(4000 + 1 + 40 * 4 + 20 < STEPS / 50);
  // Visits alone, with no key charged again, are over it: each block, its binding and parts, the schema, its list,
  // and each of 40 entries with its name, then the type.
  assert.ok(4000 * (1 + 1 + 3 + 1 + 1 + 40 * 2 + 1) > STEPS);
  assert.deepEqual(codes(small.section, {}, small.schema), []);
  assert.deepEqual(codes(big.section, {}, big.schema), ['binding-input']);
  assert.deepEqual(codes(small.section, {}, small.schema), []);
  const block = heading({ field: 'body' });
  // 19 levels hold 3 * 19 own keys, fresh, but the copy walks 2^20 - 1 values: visits alone are over the budget.
  assert.ok(3 * 19 < STEPS / 1000 && 2 ** 20 - 1 > 4 * STEPS);
  assert.equal(projectBlock(block, { body: doubled(19) }), block);
  assert.notEqual(projectBlock(block, { body: doubled(10) }), block);
  const section = { blocks: [block] };
  assert.equal(projectSectionWithDoc(section, { body: doubled(19) }), section);
  assert.equal(resolveBlockValue(block, { body: 'Live' }), 'Live');
});

/** `levels` lists nested in each other around a string. */
function nested(levels) {
  let value = /** @type {unknown} */ ('leaf');
  for (let i = 0; i < levels; i++) value = [value];
  return value;
}

test('depth is checked before a primitive returns, and a shared empty value fits at any depth', () => {
  const block = heading({ field: 'body' });
  // The copy starts one level under the doc, so the leaf of DEPTH - 1 lists sits at DEPTH: the deepest allowed.
  assert.notEqual(projectBlock(block, { body: nested(DEPTH - 1) }), block);
  assert.equal(projectBlock(block, { body: nested(DEPTH) }), block);
  // The same empty record and list sit at depth 2 and, under DEPTH - 3 more lists, at DEPTH: both fit.
  const empty = {}, list = [];
  let deep = /** @type {unknown} */ ([empty, list]);
  for (let i = 0; i < DEPTH - 3; i++) deep = [deep];
  assert.notEqual(projectBlock(block, { body: [empty, list, deep] }), block);
  // A path of `steps` parts: its value sits at depth `steps`.
  const walk = (/** @type {number} */ steps) => {
    let doc = /** @type {unknown} */ ('Live');
    for (let i = steps - 1; i >= 0; i--) doc = { [`p${i}`]: doc };
    const path = Array.from({ length: steps }, (_, i) => `p${i}`).join('.');
    return resolveBlockValue(heading({ field: path }), /** @type {Record<string, unknown>} */ (doc));
  };
  assert.equal(walk(DEPTH), 'Live');
  assert.equal(walk(DEPTH + 1), undefined);
});

test('replaced built-ins and planted prototype getters change nothing', () => {
  const section = { blocks: [heading({ field: 'hero.title' }), { type: 'image', id: 'i', binding: { field: 'body' } },
    heading({ field: 'list' })] };
  const doc = { hero: { title: 'Live' }, body: { blocks: [] }, list: 'x' };
  const run = () => [codes(section, doc), resolveBlockValue(section.blocks[0], doc),
    projectSectionWithDoc(section, doc).blocks.map(({ heading: text }) => text),
    acceptsFieldValue('url', ' /a'), acceptsFieldValue('url', 'https://a.test/')];
  const expected = run();
  /** @type {[object, string, unknown][]} */
  const swaps = [[Array.prototype, 'join', () => 'f39'], [Array.prototype, 'includes', () => true],
    [Map.prototype, 'get', () => undefined], [RegExp.prototype, 'exec', () => null], [String.prototype, 'trim',
      () => ''], [WeakMap.prototype, 'get', () => undefined], [Object, 'hasOwn', () => true],
    [Reflect, 'ownKeys', () => []], [Array, 'isArray', () => false], [Set.prototype, 'has', () => false]];
  let getters = 0;
  const names = ['finding', 'parts', 'kind', 'data', 'list', 'weight', 'keys', 'values', 'field', 'mode', 'fallback',
    'src', 'alt', 'steps', 'stop'];
  const saved = swaps.map(([target, key]) => Reflect.get(target, key));
  let actual;
  try {
    for (let i = 0; i < swaps.length; i++) Reflect.set(swaps[i][0], swaps[i][1], swaps[i][2]);
    for (let i = 0; i < names.length; i++) {
      Object.defineProperty(Object.prototype, names[i], { configurable: true, get() { getters++; return 'planted'; } });
    }
    actual = run();
  } finally {
    for (let i = 0; i < names.length; i++) delete Object.prototype[names[i]];
    for (let i = 0; i < swaps.length; i++) Reflect.set(swaps[i][0], swaps[i][1], saved[i]);
  }
  assert.deepEqual(actual, expected);
  assert.equal(getters, 0);
});
