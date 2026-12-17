// Field lists, fields, sections, blocks and bindings are read as own data: no prototype, getter, hole or trap
// supplies a document field, and no Array, String, RegExp, Set or Map member a page replaces decides one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compatibleTypes, docFields, fieldIssue, fieldsError } from './doc-fields.js';

/** @typedef {import('./doc-fields.js').DocField} DocField */
const HEADLINE = () => /** @type {DocField} */ ({ name: 'headline', title: 'Headline', type: 'string' });
const LEAD = () => /** @type {DocField} */ ({ name: 'lead', title: 'Lead', type: 'text' });
const OK = '';
const NOT_LIST = 'Fields must be a list.';
/** @param {number} at @param {string} issue */
const bad = (at, issue) => `Field ${at} is not a document field (${issue}).`;
/** A section of one heading bound to `field`. @param {unknown} [field] */
const bound = (field = 'story') => ({ blocks: [{ id: 'h', type: 'heading', binding: { field } }] });
const RECOVERED = [{ name: 'story', title: 'story', type: 'string' }];
/** Send runtime input through the boundary even when it fails the declared types. */
const anyOf = (/** @type {unknown} */ value) => /** @type {any} */ (value);

/** Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them. @param {object} fields */
const plain = (fields) => Object.assign(Object.create(null), fields);

/** Runs `run` with `key` defined on `proto` by `entry` and returns what it gave; the key is put back whatever happens,
 * before any assertion runs. Array.prototype is a list, so an index planted on it grows its length: that is put back
 * too. @template T @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} entry
 * @param {() => T} run @returns {T} */
function planted(proto, key, entry, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, plain({ configurable: true, enumerable: false, ...entry }));
  try {
    return run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, plain(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}
/** @template T @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => T} run */
const polluted = (proto, key, value, run) => planted(proto, key, { value, writable: true }, run);

/** @param {object} target @param {unknown} [error] */
const throwing = (target, error = new Error('trap')) => new Proxy(target, {
  get() { throw error; }, ownKeys() { throw error; }, getOwnPropertyDescriptor() { throw error; },
  getPrototypeOf() { throw error; }, has() { throw error; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('an inherited name, title, type, binding or blocks is not there', () => {
  const titled = polluted(Object.prototype, 'title', 'Ghost', () => {
    const field = { name: 'ghost', type: 'string' };
    return [fieldsError([field]), docFields([field], null), fieldIssue([], anyOf(field))];
  });
  assert.deepEqual(titled, [bad(1, 'field-title'), [], 'field-title'], 'a field needs its own title');
  const typed = polluted(Object.prototype, 'type', 'string', () => fieldsError([{ name: 'a', title: 'A' }]));
  assert.equal(typed, bad(1, 'field-type'), 'a field needs its own type');
  const binding = polluted(Object.prototype, 'binding', { field: 'story' },
    () => docFields([], { blocks: [{ id: 'h', type: 'heading' }] }));
  assert.deepEqual(binding, [], 'a block needs its own binding');
  const blocks = polluted(Object.prototype, 'blocks', bound().blocks, () => docFields([], {}));
  assert.deepEqual(blocks, [], 'a section needs its own blocks');
  const field = polluted(Object.prototype, 'field', 'story',
    () => docFields([], { blocks: [{ id: 'h', type: 'heading', binding: {} }] }));
  assert.deepEqual(field, [], 'a binding needs its own field');
});

test('a hole is no field and no block, whatever Array.prototype holds', () => {
  const error = polluted(Array.prototype, 1, LEAD(), () => fieldsError([HEADLINE(), , { ...LEAD(), name: 'x' }]));
  assert.equal(error, bad(2, 'field'), 'a hole in a saved list is not a field from Array.prototype');
  const listed = polluted(Array.prototype, 0, LEAD(), () => docFields([, HEADLINE()], null));
  assert.deepEqual(listed, [HEADLINE()], 'a hole lists no field from Array.prototype');
  const block = polluted(Array.prototype, 0, bound().blocks[0], () => docFields([], { blocks: [,] }));
  assert.deepEqual(block, [], 'a hole in the blocks binds no field');
  const taken = polluted(Array.prototype, 0, HEADLINE(), () => fieldIssue(anyOf([, LEAD()]), HEADLINE()));
  assert.equal(taken, OK, 'a hole takes no name');
  // A heading bound as a link fits no type; its field falls back to the heading's first, never Array.prototype[0].
  const linked = { blocks: [{ id: 'h', type: 'heading', binding: { field: 'story', mode: 'link' } }] };
  assert.deepEqual(polluted(Array.prototype, 0, 'number', () => docFields([], linked)), RECOVERED);
});

test('a getter is not run and supplies nothing', () => {
  let runs = 0;
  const field = { name: 'headline', type: 'string', get title() { runs++; return 'Headline'; } };
  const blocks = { get blocks() { runs++; return bound().blocks; } };
  const got = [fieldsError([field]), docFields([field], blocks), fieldIssue([], anyOf(field))];
  assert.deepEqual(got, [bad(1, 'field-title'), [], 'field-title']);
  assert.equal(runs, 0, 'no getter ran');
});

test('each field part is read once, as data, and no trap reads it through get', () => {
  /** @type {Record<string, number>} */ const reads = {};
  let gets = 0;
  const field = new Proxy(HEADLINE(), {
    get(target, key) { gets++; return Reflect.get(target, key); },
    getOwnPropertyDescriptor(target, key) {
      if (typeof key === 'string') reads[key] = (reads[key] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.equal(fieldsError([field]), OK);
  assert.deepEqual(reads, { name: 1, title: 1, type: 1 });
  assert.equal(gets, 0, 'no part is read through get');
});

test('a proxy that throws, or a revoked one, is refused and never throws', () => {
  for (const hostile of [throwing([]), revoked(), throwing([HEADLINE()], 'string')]) {
    assert.equal(fieldsError(hostile), NOT_LIST);
    assert.deepEqual(docFields(hostile, anyOf(hostile)), []);
  }
  assert.equal(fieldsError([throwing({}), HEADLINE()]), bad(1, 'field'), 'an unreadable field is no field');
  assert.deepEqual(docFields([throwing({}), HEADLINE()], { blocks: [throwing({}), revoked()] }), [HEADLINE()]);
  assert.equal(fieldIssue([], anyOf(throwing({}))), 'field-name', 'an unreadable request has no name');
  assert.equal(fieldIssue(anyOf(throwing([])), HEADLINE()), OK, 'an unreadable list takes no name');
  assert.deepEqual(docFields([], { blocks: [{ id: 'h', type: 'heading', binding: throwing({}) }] }), []);
  assert.deepEqual(compatibleTypes(anyOf(throwing({}))), compatibleTypes(anyOf({ id: 'b' })));
});

test('a page that replaces an Array, String, RegExp, Set or Map member decides no field', () => {
  const taken = new Set(['lead']);
  const lists = () => [fieldsError([HEADLINE(), LEAD()]), fieldsError([HEADLINE(), HEADLINE()]),
    docFields([HEADLINE(), HEADLINE(), LEAD()], null), fieldIssue([HEADLINE()], HEADLINE()),
    fieldIssue(taken, LEAD()), fieldIssue([], anyOf({ name: 'seo.title', title: 'SEO', type: 'url' }))];
  const want = lists();
  assert.deepEqual(want, [OK, bad(2, 'field-exists'), [HEADLINE(), LEAD()], 'field-exists', 'field-exists', OK]);
  const broken = () => { throw new Error('replaced'); };
  for (const [proto, key, value] of /** @type {[object, PropertyKey, unknown][]} */ ([
    [Array.prototype, Symbol.iterator, broken], [Array.prototype, 'some', () => false],
    [Array.prototype, 'every', () => true], [Array.prototype, 'push', broken], [Array.prototype, 'filter', broken],
    [Array.prototype, 'includes', () => false], [String.prototype, 'trim', () => ''],
    [String.prototype, 'split', () => ['__proto__']], [String.prototype, Symbol.split, () => ['__proto__']],
    [RegExp.prototype, 'exec', () => null], [RegExp.prototype, 'test', () => false],
    [Set.prototype, 'has', () => false], [Set.prototype, 'add', broken], [Map.prototype, 'has', () => false],
  ])) {
    assert.deepEqual(polluted(proto, key, value, () => { try { return lists(); } catch (e) { return e; } }), want,
      `replacing ${String(key)} changes nothing`);
  }
  // A recovered field reads its section with the same care: no Array.prototype member decides it.
  for (const key of ['every', 'filter']) {
    assert.deepEqual(polluted(Array.prototype, key, broken, () => docFields([], bound())), RECOVERED, key);
  }
});

test('results are defined as own data, so an index setter on Array.prototype sees none', () => {
  let sets = 0;
  const entry = { get() { return undefined; }, set() { sets++; } };
  const got = planted(Array.prototype, 0, entry, () => [docFields([HEADLINE(), LEAD()], null), docFields([], bound()),
    compatibleTypes(anyOf({ id: 'h', type: 'heading' }))]);
  assert.deepEqual(got, [[HEADLINE(), LEAD()], RECOVERED, ['string', 'text']]);
  assert.equal(sets, 0, 'no setter ran');
});

test('a list’s length is described once per call', () => {
  let lengths = 0;
  /** @param {unknown[]} list */
  const counted = (list) => new Proxy(list, {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'length') lengths++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const runs = /** @type {[(list: any) => unknown, unknown][]} */ ([
    [fieldsError, bad(2, 'field-exists')], [(list) => docFields(list, null), [HEADLINE()]],
    [(list) => fieldIssue(list, LEAD()), OK], [(list) => docFields([], { blocks: list }), RECOVERED],
  ]);
  for (let i = 0; i < runs.length; i++) {
    lengths = 0;
    const list = i === 3 ? bound().blocks : [HEADLINE(), HEADLINE()];
    assert.deepEqual(runs[i][0](counted(list)), runs[i][1]);
    assert.equal(lengths, 1, `run ${i} describes length once`);
  }
});

test('the same field met twice is read once, so a name that changes on each read is still a duplicate', () => {
  let reads = 0;
  const flipping = () => new Proxy(HEADLINE(), {
    getOwnPropertyDescriptor(target, key) {
      if (key !== 'name') return Reflect.getOwnPropertyDescriptor(target, key);
      return { value: `name${reads++}`, writable: true, enumerable: true, configurable: true };
    },
  });
  const field = flipping();
  assert.equal(fieldsError([field, field]), bad(2, 'field-exists'));
  assert.equal(reads, 1, 'fieldsError reads the name once');
  reads = 0;
  const again = flipping();
  assert.deepEqual(docFields([again, again], null), [{ name: 'name0', title: 'Headline', type: 'string' }]);
  assert.equal(reads, 1, 'docFields reads the name once');
  reads = 0;
  const asked = flipping();
  assert.equal(fieldIssue([asked], asked), 'field-exists');
  assert.equal(reads, 1, 'fieldIssue reads the name once');
});

test('a page that replaces Array.isArray or another builtin static decides no field', () => {
  const lists = () => [fieldsError([HEADLINE(), LEAD()]), fieldsError([HEADLINE(), HEADLINE()]),
    docFields([HEADLINE(), , LEAD()], null), fieldIssue([HEADLINE()], HEADLINE())];
  const want = lists();
  assert.deepEqual(want, [OK, bad(2, 'field-exists'), [HEADLINE(), LEAD()], 'field-exists']);
  const broken = () => { throw new Error('replaced'); };
  for (const [owner, key, value] of /** @type {[object, string, unknown][]} */ ([
    [Array, 'isArray', () => false], [Object, 'getOwnPropertyDescriptor', () => undefined], [Object, 'hasOwn', broken],
    [Reflect, 'ownKeys', () => []], [Number, 'isSafeInteger', () => false], [Map.prototype, 'get', broken],
    [Map.prototype, 'set', broken], [Map.prototype, 'has', () => false],
  ])) {
    assert.deepEqual(polluted(owner, key, value, () => { try { return lists(); } catch (e) { return e; } }), want,
      `replacing ${key} changes nothing`);
  }
});
