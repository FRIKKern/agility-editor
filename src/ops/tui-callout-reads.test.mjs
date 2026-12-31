// A pane's leads come from built-ins taken at load: a page that later replaces String.prototype.trimEnd or Reflect,
// plants an Array.prototype index setter or an Object.prototype get or set, never changes or intercepts a lead. A type
// that is a proxy, revoked or not, or an object with getters is only compared, so no trap or getter ever runs. Every
// planted member is put back in a finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import { leads as read, QUOTE_RULE, RULE } from './tui-callout.js';

// Hostile types are the point here, so the checked signature is widened.
/** @type {(type: any) => string[]} */ const leads = read;

const CALLOUT = ['▌ ', '▌'];
const QUOTE = ['▎ ', '▎'];
const PLAIN = ['', ''];

/** Runs `run` with `values` planted on `target`, then puts back what was there. Index loops and descriptors with no
 * prototype only, so a planted member never runs the setup or the cleanup.
 * @template T @param {any} target @param {Record<PropertyKey, PropertyDescriptor>} values @param {() => T} run
 * @returns {T} */
function planted(target, values, run) {
  const keys = Reflect.ownKeys(values);
  const saved = keys.map((key) => Object.getOwnPropertyDescriptor(target, key));
  try {
    for (let i = 0; i < keys.length; i++) {
      const value = values[/** @type {any} */ (keys[i])];
      Object.defineProperty(target, keys[i], /** @type {PropertyDescriptor} */ ({ __proto__: null,
        configurable: true, ...value }));
    }
    return run();
  } finally {
    for (let i = keys.length - 1; i >= 0; i--) {
      const entry = saved[i];
      if (entry) Object.defineProperty(target, keys[i], entry);
      else delete target[keys[i]];
    }
  }
}
/** @param {unknown} value */
const data = (value) => ({ value, writable: true });
const boom = () => { throw new Error('a replaced built-in ran'); };

/** Each lead pair, read while something is planted. */
const all = () => [leads('callout'), leads('quote'), leads('paragraph'), leads(undefined)];

test('a replaced String.prototype.trimEnd never changes the row between paragraphs', () => {
  const lure = planted(String.prototype, { trimEnd: data(() => 'Lure') }, all);
  assert.deepEqual(lure, [CALLOUT, QUOTE, PLAIN, PLAIN]);
  const thrown = planted(String.prototype, { trimEnd: data(boom) }, all);
  assert.deepEqual(thrown, [CALLOUT, QUOTE, PLAIN, PLAIN]);
  assert.deepEqual([RULE, QUOTE_RULE], ['▌ ', '▎ ']);
});

test('a replaced Reflect.apply or Reflect.defineProperty never steers a lead', () => {
  const pairs = planted(Reflect, { apply: data(boom), defineProperty: data(boom) }, all);
  assert.deepEqual(pairs, [CALLOUT, QUOTE, PLAIN, PLAIN]);
});

test('an Array.prototype setter never intercepts a lead, and each lead is own data', () => {
  let ran = 0;
  const setter = { get: () => 'Lure', set: () => { ran++; } };
  const pairs = planted(Array.prototype, { 0: setter, 1: setter }, all);
  assert.equal(ran, 0);
  for (const [i, want] of [CALLOUT, QUOTE, PLAIN, PLAIN].entries()) {
    assert.ok(Array.isArray(pairs[i]));
    assert.equal(pairs[i].length, 2);
    for (const index of [0, 1]) {
      assert.deepEqual(Object.getOwnPropertyDescriptor(pairs[i], index),
        { value: want[index], writable: true, enumerable: true, configurable: true });
    }
  }
});

test('an Object.prototype get or set never runs while a lead is defined', () => {
  let ran = 0;
  const spy = () => { ran++; return 'Lure'; };
  const pairs = planted(Object.prototype, { get: data(spy), set: data(spy) }, all);
  assert.equal(ran, 0);
  assert.deepEqual(pairs.map((pair) => [Object.getOwnPropertyDescriptor(pair, 0)?.value,
    Object.getOwnPropertyDescriptor(pair, 1)?.value]), [CALLOUT, QUOTE, PLAIN, PLAIN]);
});

test('a proxy, revoked proxy or getter-laden type is only compared: no trap or getter runs', () => {
  let ran = 0;
  const count = () => { ran++; throw new Error('trap'); };
  const traps = { get: count, has: count, ownKeys: count, getOwnPropertyDescriptor: count, getPrototypeOf: count,
    apply: count };
  const proxy = new Proxy(function () {}, traps);
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const getters = { get toString() { return count; }, get valueOf() { return count; },
    get [Symbol.toPrimitive]() { return count; } };
  assert.deepEqual([leads(proxy), leads(revoked), leads(getters), leads(new String('callout'))],
    [PLAIN, PLAIN, PLAIN, PLAIN]);
  assert.equal(ran, 0);
});

test('each call hands back a fresh list, so changing one never changes the next', () => {
  const first = leads('callout');
  first[0] = 'Changed';
  first.push('More');
  assert.deepEqual(leads('callout'), CALLOUT);
  assert.notEqual(leads('quote'), leads('quote'));
});
