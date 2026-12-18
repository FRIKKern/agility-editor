// The block-words readers read a block's own data once: Object.prototype and Array.prototype never supply words, no
// getter runs, a hostile proxy reads as no block instead of throwing, and built-ins replaced after load change nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actionWords, blockWords, bodyKey, cardWords, cleanWords, figureCaption, headingWords, isLead, isMetric, isRichBody,
  paragraphWords,
} from './block-words.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
/** A saved descriptor with no prototype, so a planted Object.prototype.get cannot spoil putting it back.
 * @param {object} owner @param {PropertyKey} key */
const saved = (owner, key) => {
  const entry = describe(owner, key);
  return entry && /** @type {PropertyDescriptor} */ ({ __proto__: null, ...entry });
};

/** A data field with no prototype. @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/**
 * Runs `read` with each [owner, key, entry] planted, and always puts the originals back. Nothing is asserted while a
 * plant stands. @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => unknown} read
 */
function planted(plants, read) {
  // Indexed, never destructured: a plant may replace the array iterator.
  const before = plants.map((plant) => saved(plant[0], plant[1]));
  try {
    for (let at = 0; at < plants.length; at += 1) define(plants[at][0], plants[at][1], plants[at][2]);
    return read();
  } finally {
    for (let at = plants.length - 1; at >= 0; at -= 1) {
      const owner = plants[at][0], key = plants[at][1], was = before[at];
      if (was) define(owner, key, was);
      else delete /** @type {Record<PropertyKey, unknown>} */ (owner)[key];
    }
  }
}

const CALLOUT = { type: 'callout', title: 'Take note', text: 'Add a key detail.', tone: 'metric' };
const CARDS = { type: 'cards', slots: { title: 'Lead' },
  items: [{ title: 'One', text: 'First' }, { slots: { body: 'Two' } }] };

/** Every answer the readers give for plain blocks, one list per call. */
const answers = () => [blockWords(CALLOUT), bodyKey(CALLOUT), isMetric(CALLOUT), isRichBody(CALLOUT),
  isLead({ type: 'heading', tone: 'lead' }), cardWords(CARDS), cleanWords(' a \u200f b\r\n\u0007c ', true),
  cleanWords(' a \u200f b\r\n\u0007c '), paragraphWords({ type: 'paragraph', text: 'Plain' }),
  headingWords({ heading: 'H' }), actionWords({ label: 'Go' }), figureCaption({ label: ' Named ' })];

test('a polluted Object.prototype supplies no words, key or tone', () => {
  const keys = ['title', 'text', 'content', 'slots', 'attribution', 'tone', 'heading', 'label', 'caption', 'items'];
  const value = (/** @type {string} */ key) => key === 'slots' ? { body: 'Planted' } : 'Planted';
  const got = planted(keys.map((key) => [Object.prototype, key, field(value(key))]),
    () => [blockWords({ type: 'callout' }), blockWords({ type: 'quote' }), bodyKey({ type: 'callout' }),
      isMetric({ type: 'callout' }), isLead({ type: 'heading' }), headingWords({}), actionWords({}),
      figureCaption({}), cardWords({ type: 'cards' }), paragraphWords({ type: 'paragraph' })]);
  assert.deepEqual(got, [{ title: '', text: '', attribution: '' }, { title: '', text: '', attribution: '' }, 'text',
    false, false, undefined, undefined, undefined, [], undefined]);
});

test('a planted index on Array.prototype supplies no card and intercepts no answer', () => {
  const accessor = /** @type {PropertyDescriptor} */ ({
    __proto__: null, configurable: true, get: () => 'Planted', set: () => { throw new Error('intercepted'); } });
  const got = planted([[Array.prototype, '1', field({ title: 'Planted' })], [Array.prototype, '0', accessor]],
  () => cardWords({ type: 'cards', items: [, { title: 'Own' }] }));
  assert.deepEqual(got, ['Own']);
});

test('a getter never runs, and a hostile or revoked proxy reads as no block without throwing', () => {
  let ran = 0;
  const block = { type: 'callout' };
  define(block, 'text', /** @type {PropertyDescriptor} */ (
    { __proto__: null, enumerable: true, get: () => { ran += 1; return 'Got'; } }));
  const trap = () => { ran += 1; throw new Error('trap'); };
  const hostile = new Proxy({}, { ownKeys: trap, getOwnPropertyDescriptor: trap, get: trap });
  const { proxy, revoke } = Proxy.revocable({ type: 'callout', text: 'x' }, {});
  revoke();
  assert.deepEqual(blockWords(block), { title: '', text: '', attribution: '' });
  assert.equal(ran, 0);
  for (const value of [hostile, proxy]) {
    assert.deepEqual([blockWords(value), bodyKey(value), isMetric(value), isLead(value), isRichBody(value),
      cardWords(value), headingWords(value), actionWords(value), figureCaption(value), paragraphWords(value)],
    [null, 'text', false, false, false, [], undefined, undefined, undefined, undefined]);
  }
});

test('each record is read once, so a proxy that answers differently each time cannot split one answer', () => {
  let reads = 0;
  const block = new Proxy({ type: 'callout', text: 'First' }, { getOwnPropertyDescriptor(target, key) {
    if (key === 'text') reads += 1;
    return key === 'text' ? { value: reads === 1 ? [{ text: 'Rich' }] : 'Plain', enumerable: true,
      configurable: true, writable: true } : Reflect.getOwnPropertyDescriptor(target, key);
  } });
  assert.deepEqual([isRichBody(block), reads], [true, 1]);
});

test('built-ins replaced after load change no answer', () => {
  const before = answers();
  const broken = () => { throw new Error('replaced'); };
  const got = planted([[String.prototype, 'replace', field(broken)], [String.prototype, 'trim', field(broken)],
    [String.prototype, 'slice', field(broken)], [RegExp.prototype, 'exec', field(broken)],
    [Array.prototype, 'includes', field(broken)], [Array.prototype, 'filter', field(broken)],
    [Array.prototype, 'flatMap', field(broken)], [Array.prototype, 'map', field(broken)],
    [Array.prototype, 'find', field(broken)], [Array.prototype, Symbol.iterator, field(broken)],
    [Array, 'isArray', field(broken)], [globalThis, 'String', field(broken)]], answers);
  assert.deepEqual(got, before);
  assert.deepEqual(before.slice(5, 8), [['Lead', 'One', 'First', 'Two'], 'a  b\n c', 'a b c']);
});

test('rich card words read with Object, Reflect, Array, Number, Set and String members replaced after load', () => {
  const first = { title: { blocks: [{ runs: ['One ', { text: 'card' }] }] },
    content: [{ type: 'text', value: 'Body' }] };
  const block = { type: 'cards', slots: { title: [{ text: 'Lead' }] }, items: [first] };
  const before = cardWords(block);
  const broken = () => { throw new Error('replaced'); };
  const members = /** @type {[object, string][]} */ ([[Object, 'create'], [Object, 'defineProperty'],
    [Object, 'getOwnPropertyDescriptor'], [Object, 'hasOwn'], [Object, 'keys'], [Reflect, 'ownKeys'],
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'defineProperty'], [Reflect, 'construct'], [Array, 'isArray'],
    [Number, 'isSafeInteger'], [Number, 'isInteger'], [Set.prototype, 'add'], [Set.prototype, 'has'],
    [Set.prototype, 'delete'], [globalThis, 'Number'], [globalThis, 'Set'], [globalThis, 'String']]);
  const got = planted(members.map((m) => [m[0], m[1], field(broken)]), () => cardWords(block));
  assert.deepEqual(before, ['Lead', 'One card', 'Body']);
  assert.deepEqual(got, before);
});

test('a card list proxy has its length, its keys and each item read once', () => {
  /** @type {Record<string, number>} */ const reads = { __proto__: null };
  const count = (/** @type {PropertyKey} */ key) => { reads[String(key)] = (reads[String(key)] ?? 0) + 1; };
  const items = new Proxy([{ title: 'One' }, { text: 'Two' }], {
    getOwnPropertyDescriptor(target, key) { count(key); return Reflect.getOwnPropertyDescriptor(target, key); },
    ownKeys(target) { count('keys'); return Reflect.ownKeys(target); },
    get(target, key) { count(`get ${String(key)}`); return Reflect.get(target, key); } });
  assert.deepEqual(cardWords({ type: 'cards', items }), ['One', 'Two']);
  assert.deepEqual({ ...reads }, { length: 1, keys: 1, 0: 1, 1: 1 });
});
