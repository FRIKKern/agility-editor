import assert from 'node:assert/strict';
import test from 'node:test';
import { validateFieldRules } from './field-rules.js';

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

test('a replaced Number.isFinite cannot let a non-finite number past the type check', () => {
  const schema = { type: 'post', fields: [{ name: 'n', type: 'number', title: 'N' }] };
  const saved = Number.isFinite;
  let result;
  try {
    Number.isFinite = () => true;
    result = validateFieldRules(schema, { n: Infinity });
  } finally { Number.isFinite = saved; }
  assert.equal(Number.isFinite, saved);
  assert.equal(codes(result).includes('web:field-value@values.n'), true);
});

test('a replaced Number.isSafeInteger cannot bypass whole-number validation on maxLength', () => {
  const schema = { type: 'post', fields: [{ name: 't', type: 'string', title: 'T',
    constraints: { maxLength: 5.5 } }] };
  const saved = Number.isSafeInteger;
  let result;
  try {
    Number.isSafeInteger = () => true;
    result = validateFieldRules(schema, { t: 'ok' });
  } finally { Number.isSafeInteger = saved; }
  assert.equal(Number.isSafeInteger, saved);
  assert.equal(codes(result).includes('web:field-constraints@schema.fields[0].constraints'), true);
});

test('a list with an extra Symbol key is refused instead of read as the length', () => {
  const sym = Symbol('ghost');
  const fields = [{ name: 'title', type: 'string', title: 'T' }];
  Object.defineProperty(fields, sym, { enumerable: true, value: 'extra', writable: true, configurable: true });
  const result = validateFieldRules({ type: 'post', fields }, { title: 'x' });
  assert.deepEqual(codes(result).sort(), ['email:field-schema@schema', 'tui:field-schema@schema',
    'web:field-schema@schema']);
});

test('a list whose ownKeys reports a phantom index without a descriptor is refused', () => {
  const phantom = new Proxy([{ name: 'x', type: 'string', title: 'T' }], {
    ownKeys: () => ['0', '1', 'length'],
    getOwnPropertyDescriptor: (target, key) => key === '1' ? undefined : Reflect.getOwnPropertyDescriptor(target, key),
  });
  const result = validateFieldRules({ type: 'post', fields: phantom }, {});
  assert.deepEqual(codes(result).sort(), ['email:field-schema@schema', 'tui:field-schema@schema',
    'web:field-schema@schema']);
});
