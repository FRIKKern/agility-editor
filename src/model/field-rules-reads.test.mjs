import assert from 'node:assert/strict';
import test from 'node:test';
import { validateFieldRules } from './field-rules.js';

// A synthetic schema that validates cleanly: one required string field with simple constraints.
function fixture() {
  return {
    schema: { type: 'post', fields: [{ name: 'title', type: 'string', title: 'Title', required: true,
      constraints: { minLength: 1, maxLength: 60 } }] },
    values: { title: 'Hello' },
  };
}

const codes = (findings) => findings.map(({ code, path, surface }) => `${surface}:${code}@${path}`);

test('valid synthetic evidence reports no findings', () => {
  const { schema, values } = fixture();
  assert.deepEqual(validateFieldRules(schema, values), []);
});

test('a getter planted on Object.prototype never supplies a schema or value', () => {
  const saved = Object.getOwnPropertyDescriptor(Object.prototype, 'type');
  let typeCalls = 0;
  try {
    Object.defineProperty(Object.prototype, 'type', { configurable: true,
      get: () => { typeCalls++; return 'post'; } });
    const result = validateFieldRules({ fields: [] }, {});
    assert.equal(typeCalls, 0);
    assert.deepEqual(codes(result).sort(), ['email:field-schema@schema', 'tui:field-schema@schema',
      'web:field-schema@schema']);
  } finally {
    if (saved) Object.defineProperty(Object.prototype, 'type', saved);
    else Reflect.deleteProperty(Object.prototype, 'type');
  }
  assert.equal(Object.hasOwn(Object.prototype, 'type'), false);
});

test('a hostile proxy on the schema becomes a schema finding, never a thrown error', () => {
  const hostile = new Proxy({}, {
    getOwnPropertyDescriptor: () => { throw new Error('boom'); },
    ownKeys: () => { throw new Error('boom'); },
    getPrototypeOf: () => { throw new Error('boom'); },
  });
  const result = validateFieldRules(hostile, { title: 'x' });
  assert.deepEqual(codes(result).sort(), ['email:field-schema@schema', 'tui:field-schema@schema',
    'web:field-schema@schema']);
});

test('a revoked proxy supplied as values becomes a values finding', () => {
  const { schema } = fixture();
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const result = validateFieldRules(schema, /** @type {never} */ (proxy));
  assert.deepEqual(codes(result).sort(), ['email:field-values@values', 'tui:field-values@values',
    'web:field-values@values']);
});

test('a throwing getter on a field is read as no data, never run', () => {
  let calls = 0;
  const hostileField = {};
  Object.defineProperty(hostileField, 'name', { enumerable: true,
    get: () => { calls++; throw new Error('boom'); } });
  Object.defineProperty(hostileField, 'type', { enumerable: true, value: 'string' });
  Object.defineProperty(hostileField, 'title', { enumerable: true, value: 'T' });
  const schema = { type: 'post', fields: [hostileField] };
  const result = validateFieldRules(schema, {});
  assert.equal(calls, 0);
  // Missing name: the field refuses as `field-schema` once per surface.
  assert.deepEqual(codes(result).sort(), ['email:field-schema@schema.fields[0]',
    'tui:field-schema@schema.fields[0]', 'web:field-schema@schema.fields[0]']);
});

test('a planted length is refused: a short-length proxy cannot hide a field', () => {
  const sparseFields = [];
  sparseFields.length = 0xffffffff;
  const result = validateFieldRules({ type: 'post', fields: sparseFields }, {});
  assert.deepEqual(codes(result).sort(), ['email:field-schema@schema', 'tui:field-schema@schema',
    'web:field-schema@schema']);
});

test('a fields list whose keys mismatch its length is refused', () => {
  const liar = new Proxy([], {
    ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (target, key) => key === '0'
      ? { value: { name: 'x', type: 'string', title: 'X' }, enumerable: true, writable: true, configurable: true }
      : key === 'length'
        ? { value: 3, enumerable: false, writable: true, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, key),
  });
  const result = validateFieldRules({ type: 'post', fields: liar }, {});
  assert.deepEqual(codes(result).sort(), ['email:field-schema@schema', 'tui:field-schema@schema',
    'web:field-schema@schema']);
});

test('replaced built-ins change no finding', () => {
  // A schema missing the required title: the hardened reader must report the same findings even when every
  // built-in it uses is replaced beforehand. Main uses `Array.isArray` and `Reflect.ownKeys` live, so the
  // fields list is read as not-a-list and the findings differ.
  const missing = { type: 'post', fields: [{ name: 'title', type: 'string', title: 'Title', required: true,
    constraints: { minLength: 1, maxLength: 60 } }] };
  const expected = validateFieldRules(missing, {});
  const O = Object, R = Reflect, N = Number;
  const saved = { isArray: Array.isArray, hasOwn: O.hasOwn, ownKeys: R.ownKeys,
    describe: R.getOwnPropertyDescriptor, protoOf: R.getPrototypeOf, isInteger: N.isInteger };
  let actual;
  try {
    Array.isArray = /** @type {never} */ (() => false);
    O.hasOwn = () => false;
    R.ownKeys = () => [];
    R.getOwnPropertyDescriptor = () => undefined;
    R.getPrototypeOf = () => null;
    N.isInteger = () => false;
    actual = validateFieldRules(missing, {});
  } finally {
    Array.isArray = saved.isArray;
    O.hasOwn = saved.hasOwn;
    R.ownKeys = saved.ownKeys;
    R.getOwnPropertyDescriptor = saved.describe;
    R.getPrototypeOf = saved.protoOf;
    N.isInteger = saved.isInteger;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Array.isArray, saved.isArray);
  assert.deepEqual(actual, expected);
});

test('an accessor on a constraints record refuses it as invalid constraints', () => {
  let calls = 0;
  const accessor = {};
  Object.defineProperty(accessor, 'maxLength', { enumerable: true,
    get: () => { calls++; return 10; } });
  const schema = { type: 'post', fields: [{ name: 'title', type: 'string', title: 'T', constraints: accessor }] };
  const result = validateFieldRules(schema, {});
  assert.equal(calls, 0);
  assert.deepEqual(codes(result).sort(), ['email:field-constraints@schema.fields[0].constraints',
    'tui:field-constraints@schema.fields[0].constraints',
    'web:field-constraints@schema.fields[0].constraints']);
});

test('a media value whose alt getter throws is read as missing alt, never as a throw', () => {
  const schema = { type: 'post', fields: [{ name: 'photo', type: 'image', title: 'Photo',
    constraints: { altRequired: true } }] };
  let altCalls = 0;
  const media = {};
  Object.defineProperty(media, 'src', { enumerable: true, value: 'https://example.com/a.png' });
  Object.defineProperty(media, 'alt', { enumerable: true,
    get: () => { altCalls++; throw new Error('boom'); } });
  const result = validateFieldRules(schema, { photo: media });
  const paths = codes(result).sort();
  // The `alt` getter never runs: altRequired fires because alt reads as missing.
  assert.equal(altCalls, 0);
  assert.equal(paths.includes('web:field-alt-required@values.photo.alt'), true);
});

test('an object met twice in one call is read once by descriptor', () => {
  let descriptors = 0;
  const shared = new Proxy({ type: 'post', fields: [] }, {
    getOwnPropertyDescriptor: (target, key) => { descriptors++; return Reflect.getOwnPropertyDescriptor(target, key); },
    ownKeys: Reflect.ownKeys, getPrototypeOf: () => Object.prototype,
  });
  validateFieldRules(shared, {});
  const first = descriptors;
  // Each field access (`type`, `fields`) happens through the memo: the proxy sees at most one descriptor read per key.
  assert.equal(first > 0 && first <= 4, true);
});

test('a plain policy never runs a getter planted on Object.prototype for severity keys', () => {
  const saved = Object.getOwnPropertyDescriptor(Object.prototype, 'web');
  let calls = 0;
  try {
    Object.defineProperty(Object.prototype, 'web', { configurable: true,
      get: () => { calls++; return { minLength: 'warning' }; } });
    const { schema, values } = fixture();
    // No `severity` key at all: the planted key must not sneak in through policy = undefined.
    const result = validateFieldRules(schema, values);
    assert.deepEqual(result, []);
    assert.equal(calls, 0);
  } finally {
    if (saved) Object.defineProperty(Object.prototype, 'web', saved);
    else Reflect.deleteProperty(Object.prototype, 'web');
  }
  assert.equal(Object.hasOwn(Object.prototype, 'web'), false);
});
