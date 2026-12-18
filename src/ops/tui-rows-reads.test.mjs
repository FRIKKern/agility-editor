import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldRows, hang, headingRule, validCols, validId } from './tui-rows.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
/** A saved descriptor with no prototype, so a planted Object.prototype.get cannot spoil putting it back.
 * @param {object} owner @param {PropertyKey} key */
const saved = (owner, key) => {
  const entry = describe(owner, key);
  return entry && /** @type {PropertyDescriptor} */ ({ __proto__: null, ...entry });
};
const ARRAY_LENGTH = /** @type {PropertyDescriptor} */ (saved(Array.prototype, 'length'));

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor.
 * @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/**
 * Runs `read` with each [owner, key, entry] planted, and always puts the originals back, Array.prototype's length
 * too. The originals are saved before the planting, and the planting happens inside the try. Nothing is asserted
 * while a plant stands; a throw is returned as the answer.
 * @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => unknown} read
 */
function planted(plants, read) {
  const before = plants.map(([owner, key]) => saved(owner, key));
  try {
    for (const [owner, key, entry] of plants) define(owner, key, entry);
    try {
      return read();
    } catch (error) {
      return error;
    }
  } finally {
    for (let at = plants.length - 1; at >= 0; at -= 1) {
      const [owner, key] = plants[at];
      if (before[at]) define(owner, key, before[at]);
      else delete owner[key];
    }
    define(Array.prototype, 'length', ARRAY_LENGTH);
  }
}

/** A value whose every conversion and every trap is counted: none of them may run. */
function hostile() {
  const ran = { count: 0 };
  const count = () => { ran.count += 1; return undefined; };
  const object = { toString: () => { ran.count += 1; return 'x'; }, valueOf: () => { ran.count += 1; return 9; } };
  const proxy = new Proxy([], { get: count, has: () => { ran.count += 1; return false; } });
  return { ran, object, proxy };
}

const TITLES = [{ name: 'hero.title', title: '  Hero\n‮title  ' }, { name: 'long', title: 'w '.repeat(40) }];

/** Every answer the rows give, one list per call. */
const answers = () => [headingRule(1, ['abc', 'abcde']), headingRule(4, ['ab']), headingRule(7, ['abc']),
  headingRule(0, ['ab']), headingRule('2', ['ab']), fieldRows('hero.title', 40, TITLES), fieldRows('long', 30, TITLES),
  fieldRows('plain', 40, TITLES), hang('one two three four', 10, '→ '), validCols(8), validCols(7), validId(' a '),
  validId('  ')];

const EXPECTED = ['═════', '··', '───', '──', '──', ['[field: Hero title]'],
  ['[field: w w w w w w w w w w', '  w w w w w w w w w w w w w…]'], ['[field:plain]'],
  ['→ one two', '  three', '  four'], true, false, true, false];

test('the rows read as before with nothing planted', () => {
  assert.deepEqual(answers(), EXPECTED);
});

test('a planted Array.prototype index or polluted Object.prototype changes no rule and no field title', () => {
  const got = planted([[Array.prototype, '6', field('#')], [Array.prototype, '-1', field('#')],
    [Object.prototype, 'title', field('Planted')], [Object.prototype, 'name', field('plain')],
    [Object.prototype, 'value', field('planted')], [Object.prototype, 'enumerable', field(true)],
    [Object.prototype, 'get', field(() => 'planted')], [Object.prototype, 'set', field(() => {})]], answers);
  assert.deepEqual(got, EXPECTED);
});

test('replaced built-ins change no row', () => {
  const boom = () => { throw new Error('planted'); };
  const got = planted([[Array.prototype, 'map', field(boom)], [Array.prototype, 'reduce', field(boom)],
    [Array.prototype, 'find', field(boom)], [Array.prototype, 'push', field(boom)], [Math, 'max', field(() => 99)],
    [Number, 'isInteger', field(() => false)], [Number, 'isSafeInteger', field(() => false)],
    [String.prototype, 'repeat', field(() => 'planted')], [String.prototype, 'trim', field(() => '')],
    [String.prototype, 'replace', field(() => 'planted')], [String.prototype, 'slice', field(() => 'p')],
    [RegExp.prototype, 'exec', field(() => null)], [RegExp.prototype, Symbol.replace, field(boom)],
    [Object, 'getOwnPropertyDescriptor', field(boom)], [Object, 'defineProperty', field(boom)],
    [Object, 'hasOwn', field(() => false)], [Array, 'isArray', field(() => false)], [Reflect, 'apply', field(boom)]],
  answers);
  assert.deepEqual(got, EXPECTED);
});

test('rows and titles behind getters, proxies and prototypes are no data, and no getter or trap runs', () => {
  const ran = { count: 0 };
  const getter = () => { ran.count += 1; return 'a very long row indeed'; };
  const rows = ['ab'];
  define(rows, 1, { get: getter, enumerable: true, configurable: true });
  const middle = Object.setPrototypeOf({ 1: 'a long inherited row' }, Array.prototype);
  const inherited = Object.setPrototypeOf(['ab'], middle);
  inherited.length = 2;
  const titles = [{ name: 'k', get title() { return getter(); } }];
  const named = [Object.setPrototypeOf({ title: 'Inherited name' }, { name: 'k' })];
  assert.deepEqual([headingRule(2, rows), headingRule(2, inherited), fieldRows('k', 40, titles),
    fieldRows('k', 40, named)], ['──', '──', ['[field:k]'], ['[field:k]']]);
  assert.equal(ran.count, 0);
});

test('a throwing or revoked proxy reads as no rows and no titles, and its error is never passed on', () => {
  const boom = () => { throw new Error('trap'); };
  const throwing = new Proxy(['abc'], { getOwnPropertyDescriptor: boom, get: boom, has: boom, ownKeys: boom });
  const { proxy: revoked, revoke } = Proxy.revocable(['abc'], {});
  revoke();
  assert.deepEqual([headingRule(1, throwing), headingRule(1, revoked), fieldRows('k', 40, throwing),
    fieldRows('k', 40, revoked)], ['', '', ['[field:k]'], ['[field:k]']]);
});

test('a list that claims more than 65535 rows is no list, and its other entries are never asked for', () => {
  let asked = 0;
  const huge = new Proxy(['abc'], { getOwnPropertyDescriptor(target, key) {
    asked += 1;
    return key === 'length' ? { value: 2 ** 32 - 1, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(target, key);
  } });
  assert.deepEqual([headingRule(1, huge), fieldRows('k', 40, huge)], ['', ['[field:k]']]);
  assert.equal(asked, 2);
  const most = Array.from({ length: 65535 }, () => 'a');
  assert.equal(headingRule(1, most), '═');
});

test('a key, column count, lead or level that is not what it should be is never converted', () => {
  const { ran, object, proxy } = hostile();
  const got = [fieldRows(object, 40, TITLES), fieldRows(proxy, 40, TITLES), fieldRows('k', object, proxy),
    hang('one two', object), hang('one two', 20, object), hang(object, 20), headingRule(object, proxy),
    validCols(object), validId(object), validId(proxy)];
  assert.deepEqual(got, [[], [], ['[field:k]'], ['one two'], ['one two'], [''], '', false, false, false]);
  assert.equal(ran.count, 0);
});
