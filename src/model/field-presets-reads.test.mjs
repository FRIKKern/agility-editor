import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './field-presets.js';

// Hostile input is the point, so the declared types do not apply here.
const { FIELD_PRESETS, normalizeFieldValue, validateFieldValue } = /** @type {any} */ (typed);

/** Each preset with a canonical, a supplied and a refused value. */
const CASES = [
  ['date', '2024-02-29'], ['date', ' 2000-02-29 '], ['date', '2023-02-29'], ['date', '2024-00-05'],
  ['date', '2024-13-05'], ['date', '2024-99-05'],
  ['money', 'USD 12.50'], ['money', ' usd  12.5 '], ['money', 'kwd 2.5'], ['money', 'USD -0.0'], ['money', 'JPY 1.0'],
  ['money', 'USD 1.001'], ['money', 'ZZZ 2'],
  ['email', 'a.tag@example.test'], ['email', ' A.Tag+list@EXAMPLE.TEST '], ['email', 'a..b@example.test'],
  ['email', 'a@@example.test'], ['email', 'a@example'],
  ['url', 'https://example.test/'], ['url', ' HTTPS://EXAMPLE.TEST:443/a/../b?q=1#top '],
  ['url', 'https://user@example.test'], ['url', 'ftp://example.test'], ['url', 'https://example.test:99999'],
  ['status', 'draft'], ['status', ' IN-REVIEW '], ['status', 'pending'], ['status', 'constructor'],
  ['slug', 'a-page-4'], ['slug', ' A page 4 '], ['slug', 'two--words'], ['slug', 'café'],
  ['percentage', 12.5], ['percentage', ' 12.5 % '], ['percentage', '100.000%'], ['percentage', -0],
  ['percentage', '25%%'], ['percentage', '101%'], ['percentage', '0.' + '0'.repeat(325) + '1'],
  ['toString', 'draft'], ['__proto__', 'draft'], ['unknown', 'draft'],
];

/** Every case normalized and validated, as plain data. */
function run() {
  const out = [];
  for (let i = 0; i < CASES.length; i += 1) {
    const name = CASES[i][0], value = CASES[i][1];
    Object.defineProperty(out, i, { value: [normalizeFieldValue(name, value, 'fields.sample'),
      validateFieldValue(name, value, 'fields.sample')], writable: true, enumerable: true, configurable: true });
  }
  return out;
}

const CLEAN = run();

/** Calls `body`, answering what it threw as `{ threw }`, so a test can assert it never throws.
 * @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Data descriptors for each of `values`. @param {any} values */
function data(values) {
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const descriptors = {};
  for (const key of Reflect.ownKeys(values)) {
    const value = values[key];
    descriptors[/** @type {any} */ (key)] = /** @type {PropertyDescriptor} */
      ({ __proto__: null, value, writable: true, enumerable: false, configurable: true });
  }
  return descriptors;
}

/** Runs `body` with each of `descriptors` planted on its object, then puts back what they replaced. Only indexed
 * reads run while they are planted, as an iterator or a member they replace would end the test's own loops.
 * @param {[any, Record<PropertyKey, PropertyDescriptor>][]} plants @param {() => any} body */
function planted(plants, body) {
  const length = { __proto__: null, ...Object.getOwnPropertyDescriptor(Array.prototype, 'length') };
  /** @type {any[]} */ const targets = [], keys = [], adds = [], before = [];
  for (const [target, descriptors] of plants) {
    for (const key of Reflect.ownKeys(descriptors)) {
      targets.push(target);
      keys.push(key);
      // Null-prototype descriptors, so a planted `value`, `get` or `set` never answers for them.
      adds.push({ __proto__: null, ...descriptors[/** @type {any} */ (key)] });
      const was = Object.getOwnPropertyDescriptor(target, key);
      before.push(was && { __proto__: null, ...was });
    }
  }
  const count = targets.length;
  let result;
  try {
    for (let i = 0; i < count; i += 1) Object.defineProperty(targets[i], keys[i], adds[i]);
    result = attempt(body);
  } finally {
    for (let i = count - 1; i >= 0; i -= 1) {
      delete targets[i][keys[i]];
      if (before[i]) Object.defineProperty(targets[i], keys[i], before[i]);
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
  return result;
}

test('the clean answers are the presets\' own', () => {
  /** @param {string} name @param {unknown} value */
  const at = (name, value) => CLEAN[CASES.findIndex((one) => one[0] === name && one[1] === value)];
  deepEqual(at('date', '2024-02-29')[0], { ok: true, value: '2024-02-29' });
  equal(at('date', '2024-00-05')[0].ok, false);
  deepEqual(at('money', ' usd  12.5 ')[0], { ok: true, value: 'USD 12.50' });
  deepEqual(at('url', ' HTTPS://EXAMPLE.TEST:443/a/../b?q=1#top ')[0],
    { ok: true, value: 'https://example.test/b?q=1#top' });
  deepEqual(at('slug', ' A page 4 ')[0], { ok: true, value: 'a-page-4' });
  deepEqual(at('toString', 'draft')[1],
    [{ code: 'field-preset', path: 'fields.sample', message: 'Choose a supported field preset.' }]);
});

test('an index planted on Array.prototype or Object.prototype makes no month of a date', () => {
  const month = { 12: 31, 13: 31, 98: 31 };
  deepEqual(planted([[Array.prototype, data(month)], [Object.prototype, data({ '-1': 31, ...month })]], run), CLEAN);
});

test('replaced RegExp members match, replace and split nothing', () => {
  deepEqual(planted([[RegExp.prototype, data({ exec: () => null, test: () => true,
    [Symbol.replace]: () => 'planted', [Symbol.split]: () => ['planted'], [Symbol.match]: () => null })]], run), CLEAN);
});

test('replaced String members change no word, case or part', () => {
  deepEqual(planted([[String.prototype, data({ toLowerCase: () => 'planted', toUpperCase: () => 'USD',
    split: () => ['a', 'b'], replace: () => 'planted', padEnd: () => 'planted', includes: () => false,
    at: () => 'a', trim: () => 'planted', [Symbol.split]: () => ['planted'],
    [Symbol.iterator]: function* () { yield 'x'; } })]], run), CLEAN);
});

test('replaced Array members and iterators end no read', () => {
  const thrower = () => { throw new Error('planted'); };
  deepEqual(planted([[Array.prototype, data({ [Symbol.iterator]: thrower, every: () => true, find: () => 'draft',
    at: () => 'test', map: thrower, flatMap: thrower, includes: () => false })]], run), CLEAN);
});

test('a replaced Map get, Object.hasOwn or Object.is gives no currency, preset or canonical match', () => {
  deepEqual(planted([[Map.prototype, data({ get: () => 9 })], [Object, data({ hasOwn: () => true, is: () => true })]],
    run), CLEAN);
});

test('a replaced global URL or Number, or a planted href, parses no address or number', () => {
  class Planted { constructor() { this.href = 'https://planted.test/'; } static canParse() { return true; } }
  deepEqual(planted([[globalThis, data({ URL: Planted, Number: () => 1 })]], run), CLEAN);
  deepEqual(planted([[URL.prototype, data({ href: 'https://planted.test/' })]], run), CLEAN);
});

test('setters on Object.prototype and Array.prototype see no answer', () => {
  const thrower = () => { throw new Error('planted'); };
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const setters = {};
  for (const key of ['ok', 'value', 'findings', 'code', 'path', 'message']) {
    setters[key] = { get: thrower, set: thrower, enumerable: false, configurable: true };
  }
  const indices = { 0: { get: thrower, set: thrower, configurable: true },
    1: { get: thrower, set: thrower, configurable: true } };
  const got = planted([[Object.prototype, setters], [Array.prototype, indices]], () => {
    const value = normalizeFieldValue('email', ' A@EXAMPLE.TEST ', 'p');
    const refused = normalizeFieldValue('slug', 'two--words', 'p');
    return [Object.getOwnPropertyDescriptor(value, 'value')?.value,
      Object.getOwnPropertyDescriptor(Object.getOwnPropertyDescriptor(refused, 'findings')?.value[0], 'code')?.value];
  });
  deepEqual(got, ['A@example.test', 'field-slug']);
});

test('a hostile or revoked proxy as a name or value is refused as data, and no trap runs', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps += 1; return () => { throw new Error('trap'); }; } });
  const hostile = new Proxy({}, handler);
  const r = Proxy.revocable({}, {});
  r.revoke();
  for (const input of [hostile, r.proxy]) {
    for (const name of Object.keys(FIELD_PRESETS)) {
      deepEqual(attempt(() => normalizeFieldValue(name, input)), { ok: false,
        findings: [{ code: 'field-' + name, path: 'value', message: FIELD_PRESETS[name].hint }] });
    }
    deepEqual(attempt(() => validateFieldValue(input, 'draft')),
      [{ code: 'field-preset', path: 'value', message: 'Choose a supported field preset.' }]);
  }
  equal(traps, 0);
});
