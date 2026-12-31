// The binding audit reads its input once per call as own data: no getter runs, no prototype supplies a value, a
// proxy answers each question once, a callable is refused before any trap, and replaced built-ins decide nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditBindings as typed } from './binding-audit.js';

/** The API under hostile input: the argument is whatever a caller may pass. */
const auditBindings = /** @type {(input: unknown) => { ok: boolean, issues: Record<string, unknown>[] }} */ (
  /** @type {unknown} */ (typed));
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError
  && /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'binding-audit-unreadable';
const field = (name, type = 'text') => ({ name, type, title: name });

/** An input that reaches every issue kind on the web surface, with a Stage 2 overlay. */
function sample() {
  return {
    doc: { a: 'Visit', u: 'https://example.test/a', img: { src: '/a.png' }, rich: { blocks: [] }, story: { t: 'x' } },
    schema: { type: 'page', fields: [field('a'), field('u', 'url'), field('img', 'image'),
      field('rich', 'portableDoc'), field('z'), { ...field('b'), key: 'old' }, field('dup'), field('dup')] },
    surfaces: { web: { blocks: [
      { id: 'h', type: 'heading', binding: { field: 'a' }, intent: { role: 'lead' } },
      { id: 'c', type: 'heading', binding: { field: 'u' }, intent: { role: 'lead' } },
      { id: 'l', type: 'action', binding: { field: 'u', mode: 'link' } },
      { id: 'm', type: 'heading', binding: { field: 'story.t' } },
      { id: 'o', type: 'heading', binding: { field: 'old' } },
      { id: 'x', type: 'heading', binding: { field: 'nowhere' } },
      { id: 'n', type: 'field-bound' },
      { id: 'p', type: 'figure', binding: { field: 'img' } },
      { id: 'r', type: 'paragraph', binding: { field: 'rich' }, boundFieldRefs: ['a', { field: 'bad path!' }] },
      { id: 'd', type: 'heading', binding: { field: 'dup' } },
    ] } },
    overlays: { web: { blocks: [{ id: 'h', type: 'heading', binding: { field: 'a', fallback: 'x' } },
      { id: 'l', type: 'action', binding: { field: 'u', mode: 'link' }, hidden: true }] } },
  };
}
const expected = JSON.stringify(auditBindings(sample()));

test('the sample reaches each kind of issue, so the cases below compare something', () => {
  const codes = new Set(auditBindings(sample()).issues.map(({ code }) => code));
  for (const code of ['binding-role-conflict', 'binding-missing', 'stale-schema', 'missing-schema',
    'binding-empty', 'binding-path', 'overlay-binding-drop', 'overlay-binding-shadow']) {
    assert.ok(codes.has(code), code);
  }
});

test('a getter anywhere never runs and reads as an own undefined', () => {
  let runs = 0;
  const input = sample();
  const block = /** @type {Record<string, unknown>} */ (input.surfaces.web.blocks[0]);
  Object.defineProperty(block, 'text', { get() { runs++; return 'x'; }, enumerable: true });
  Object.defineProperty(input.doc, 'ghost', { get() { runs++; return 'x'; }, enumerable: true });
  Object.defineProperty(input.schema.fields[0], 'extra', { get() { runs++; return 'x'; } });
  assert.equal(JSON.stringify(auditBindings(input)), expected);
  const bound = sample();
  Object.defineProperty(bound.surfaces.web.blocks[0], 'binding', { get() { runs++; return { field: 'z' }; } });
  const issues = auditBindings(bound).issues.filter(({ blockId }) => blockId === 'h');
  assert.deepEqual(issues, []);
  assert.equal(runs, 0);
});

test('each object is described once per call, even when it is shared', () => {
  /** @type {Map<string, number>} */ const counts = new Map();
  /** @param {string} name @param {object} target */
  const watch = (name, target) => new Proxy(target, {
    ownKeys(t) { counts.set(`${name} keys`, (counts.get(`${name} keys`) ?? 0) + 1); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) {
      const at = `${name} ${String(key)}`;
      counts.set(at, (counts.get(at) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    get() { assert.fail('a get trap ran'); },
    has() { assert.fail('a has trap ran'); },
    getPrototypeOf() { assert.fail('a getPrototypeOf trap ran'); },
  });
  const input = sample();
  const block = watch('block', { id: 'h', type: 'heading', binding: watch('binding', { field: 'a' }) });
  const list = watch('list', [block, block]);
  const surfaces = { web: { blocks: list }, email: { blocks: list }, tui: { blocks: [block] } };
  const result = auditBindings({ ...input, surfaces, overlays: { web: { blocks: list }, tui: { blocks: list } } });
  assert.ok(result.issues.length > 0);
  assert.ok(counts.size > 0);
  for (const [at, count] of counts) assert.equal(count, 1, at);
});

test('a function or a callable proxy anywhere is refused before any trap runs', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps++; return undefined; } });
  const callable = new Proxy(() => {}, handler);
  for (const bad of [() => {}, callable, class {}]) {
    const input = sample();
    /** @type {Record<string, unknown>} */ (input.doc).fn = bad;
    assert.throws(() => auditBindings(input), unreadable);
    assert.throws(() => auditBindings({ ...sample(), surfaces: { web: bad } }), unreadable);
  }
  assert.throws(() => auditBindings(callable), unreadable);
  assert.equal(traps, 0);
});

test('a throwing or revoked proxy is unreadable, and what a trap threw never reaches the caller', () => {
  const thrown = new Error('trap');
  const throwing = new Proxy({}, { ownKeys() { throw thrown; } });
  const describing = new Proxy({ a: 1 }, { getOwnPropertyDescriptor() { throw thrown; } });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const bad of [throwing, describing, revoked]) {
    const input = sample();
    /** @type {Record<string, unknown>} */ (input.surfaces.web.blocks[0]).intent = bad;
    assert.throws(() => auditBindings(input), (error) => error !== thrown && unreadable(error));
    assert.throws(() => auditBindings(bad), unreadable);
  }
});

test('planted Object.prototype and Array.prototype members supply nothing', () => {
  const planted = ['binding', 'type', 'blocks', 'child', 'block', 'sourceType', 'overlays', 'doc', 'fields',
    'schema', 'boundFieldRefs', 'boundFields', 'intent', 'role', 'hidden', 'mode', 'fallback', 'key', 'id', 'web'];
  const values = { binding: { field: 'z' }, blocks: [{ id: 'q', type: 'field-bound' }], hidden: true, web: {} };
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, { value: values[key] ?? 'planted', configurable: true });
    }
    Object.defineProperty(Array.prototype, '1', { get() { assert.fail('an index getter ran'); }, configurable: true });
    Object.defineProperty(Array.prototype, '9', { set() { assert.fail('an index setter ran'); }, configurable: true });
    const holes = sample();
    assert.equal(JSON.stringify(auditBindings(holes)), expected);
  } finally {
    for (const key of planted) delete (/** @type {Record<string, unknown>} */ (Object.prototype))[key];
    delete (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype)))['1'];
    delete (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype)))['9'];
  }
});

test('prototype-less records and own undefined read as plain data', () => {
  /** @param {unknown} value @returns {unknown} */
  const bare = (value) => {
    if (Array.isArray(value)) return value.map(bare);
    if (value === null || typeof value !== 'object') return value;
    /** @type {Record<string, unknown>} */ const out = Object.create(null);
    for (const [key, item] of Object.entries(value)) out[key] = bare(item);
    return out;
  };
  assert.equal(JSON.stringify(auditBindings(bare(sample()))), expected);
  assert.equal(JSON.stringify(auditBindings({ ...sample(), overlays: undefined })),
    JSON.stringify(auditBindings({ ...sample(), overlays: {} })));
});

// Map.prototype.get, Array.prototype.includes, join and Symbol.iterator, Object.hasOwn and
// getOwnPropertyDescriptor, Array.isArray, String trim, RegExp exec and test and URL.canParse stay out: the field
// checks this file calls in model/binding.js still look those up live.
test('built-ins replaced after load decide nothing the audit itself does', () => {
  /** @type {[object, PropertyKey[]][]} */
  const targets = [
    [Array.prototype, ['map', 'filter', 'some', 'find', 'push', 'entries', 'sort', 'flatMap', 'every', 'reduce',
      'slice', 'indexOf', 'unshift', 'concat', 'keys', 'values', 'forEach']],
    [Object, ['keys', 'assign', 'is', 'entries', 'values', 'defineProperty', 'create', 'getPrototypeOf', 'freeze']],
    [Map.prototype, ['set', 'has', 'keys', Symbol.iterator]],
    [String.prototype, ['startsWith', 'slice', 'indexOf', 'charCodeAt', 'toString']],
    [Reflect, ['apply', 'ownKeys', 'getOwnPropertyDescriptor', 'defineProperty', 'construct']],
    [WeakMap.prototype, ['get', 'set', 'has']], [Number, ['isInteger', 'isFinite']], [JSON, ['stringify']],
  ];
  const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, stringify = JSON.stringify;
  for (let t = 0; t < targets.length; t++) {
    const [target, names] = targets[t];
    for (let n = 0; n < names.length; n++) {
      const saved = describe(target, names[n]);
      let out;
      try {
        define(target, names[n], { value() { throw new Error('replaced'); }, configurable: true, writable: true });
        out = auditBindings(sample());
      } finally {
        define(target, names[n], /** @type {PropertyDescriptor} */ (saved));
      }
      assert.equal(stringify(out), expected, String(names[n]));
    }
  }
});

test('non-enumerable keys keep the rules they had: a direct block keeps them, a spread copy drops them', () => {
  const quiet = { id: 'q', type: 'heading' };
  Object.defineProperty(quiet, 'binding', { value: { field: 'missing' }, enumerable: false });
  const base = { doc: {}, schema: { fields: [] } };
  const direct = auditBindings({ ...base, surfaces: { web: { blocks: [quiet] } } });
  assert.deepEqual(direct.issues.map(({ code }) => code), ['missing-schema']);
  const wrapped = auditBindings({ ...base, surfaces: { web: { blocks: [{ block: quiet }] } } });
  assert.deepEqual(wrapped.issues, []);
});
