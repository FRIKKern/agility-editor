// Each call reads its schemas, blocks, renames, ledger, options and plan once, as own JSON data, through one memo:
// no getter or `get` trap runs, no key Object.prototype holds is read, no built-in a page replaces is called, and a
// callable, revoked or lying value is refused with the code of where it sits, never with a trap's own error.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySchemaMigration, createFieldFromBlock, diffFieldSchemas, planSchemaMigration, validateFieldSchema,
} from './field-schema.js';

/** @typedef {import('./field-schema.js').DynamicField} Field */
/** @param {string} name @param {Field['type']} [type] @returns {Field} */
const field = (name, type = 'string') => ({ name, type, title: name });
/** @param {...Field} fields */
const schema = (...fields) => ({ type: 'page', fields });
/** @param {unknown} value */
const codes = (value) => validateFieldSchema(value).map(({ code }) => code);

/** A fresh case: two schemas sharing a field, nested blocks, a rename, and a ledger that replaces a value. */
function scene() {
  const shared = { ...field('count', 'number'), constraints: { min: 0 } };
  const before = schema(field('hero.title'), shared, field('note'));
  const link = { ...field('link', 'url'), default: 'https://example.com/a' };
  const photo = { ...field('photo', 'image'), default: { src: '/a.png', alt: 'A' } };
  const after = schema(field('hero.heading', 'text'), shared, field('score', 'number'), link, photo);
  const blocks = [
    { id: 'a', type: 'heading', heading: 'Hi', binding: { field: 'hero.title', mode: 'text' } },
    { id: 's', type: 'section', layout: { frames: { wide: { area: [1, 1, 2, 2] } } }, blocks: [
      { id: 'b', type: 'counter', content: 2, binding: { field: 'count' } },
      { id: 'c', type: 'text', text: 'Note', binding: { field: 'note' } },
    ] },
  ];
  const opts = { renames: { 'hero.title': 'hero.heading' }, ledger: [{ blockId: 'c', from: 'note', to: null }] };
  return { before, after, blocks, opts };
}

/** @param {ReturnType<typeof scene>} input */
function run({ before, after, blocks, opts }) {
  const plan = planSchemaMigration(before, after, blocks, opts);
  const applied = applySchemaMigration(before, blocks, plan);
  const diff = diffFieldSchemas(before, after, blocks, opts.renames);
  return { plan, applied, diff, found: validateFieldSchema(after) };
}

/** Runs `check` with `key` on Object.prototype, and always removes it again. @param {string} key
 * @param {unknown} value @param {() => void} check */
function polluted(key, value, check) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try { check(); } finally { Reflect.deleteProperty(Object.prototype, key); }
  assert.equal(Object.hasOwn(Object.prototype, key), false);
}

test('a bound or a child list Object.prototype holds never changes a diff or a migration', () => {
  const before = schema({ ...field('count', 'number'), constraints: { min: 0 } });
  const after = schema(field('count', 'number'));
  polluted('min', 5, () => assert.deepEqual(diffFieldSchemas(before, after, []).changes, []));
  const plain = run(scene());
  polluted('blocks', [], () => assert.deepEqual(run(scene()), plain));
  polluted('binding', { field: 'note' }, () => assert.deepEqual(run(scene()), plain));
});

test('a callable proxy is refused with its code before any of its traps fires', () => {
  let traps = 0;
  const count = () => { traps += 1; };
  const handler = Object.fromEntries(['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf',
    'apply', 'construct', 'isExtensible', 'defineProperty', 'set', 'deleteProperty', 'preventExtensions']
    .map((trap) => [trap, (/** @type {unknown[]} */ ...args) => {
      count();
      return Reflect.apply(Reflect[trap], Reflect, args);
    }]));
  /** @returns {never} */
  const callable = () => /** @type {never} */ (/** @type {unknown} */ (new Proxy(function hostile() {}, handler)));
  const s = schema(field('a'));
  const block = [{ id: 'x', type: 'heading', heading: 'Hi' }];
  assert.deepEqual(codes(callable()), ['schema-data']);
  assert.deepEqual(codes(schema({ ...field('a'), default: callable() })), ['schema-data']);
  assert.throws(() => diffFieldSchemas(s, s, callable()), { code: 'data' });
  assert.throws(() => diffFieldSchemas(s, s, [], callable()), { code: 'rename' });
  assert.throws(() => planSchemaMigration(s, s, [], callable()), { code: 'data' });
  assert.throws(() => applySchemaMigration(s, [], callable()), { code: 'stale-plan' });
  assert.throws(() => createFieldFromBlock(s, block, 'x', callable()), { code: 'data' });
  assert.equal(traps, 0);
});

test('a key listed with no descriptor is no property, but an own undefined is no JSON', () => {
  const ghost = new Proxy(field('a'), { ownKeys: (t) => [...Reflect.ownKeys(t), 'ghost'] });
  assert.deepEqual(codes(schema(ghost)), []);
  assert.deepEqual(codes(schema({ ...field('a'), default: undefined })), ['schema-data']);
});
