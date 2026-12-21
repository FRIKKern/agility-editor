// Occupied paths are read once as own data, or by a Set's saved iterator: a replaced iterator, a getter, a lying
// length, a polluted Array.prototype index or a hostile proxy never decides a key, and a refusal keeps its code.
// Every built-in field-infer.js leans on is taken at load, so a page that replaces one afterwards changes nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { coerceFieldValue, generateFieldKey, inferFieldType } from './field-infer.js';

/** @param {() => unknown} run @param {string} code */
function refuses(run, code) {
  assert.throws(run, (error) => error instanceof TypeError && Reflect.get(error, 'code') === code);
}

/** Runs `check` with `target[key]` defined by `entry`, and always puts the old one back.
 * @param {object} target @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} check */
function replaced(target, key, entry, check) {
  const old = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, ...entry });
  try {
    check();
  } finally {
    if (old) Object.defineProperty(target, key, old);
    else Reflect.deleteProperty(target, key);
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(target, key), old);
}

/** @returns {string[]} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
const trap = () => { throw new Error('trap'); };

test('a replaced Array iterator neither hides nor plants an occupied path', () => {
  const planted = function* () { yield 'doc.other'; };
  replaced(Array.prototype, Symbol.iterator, { value: planted, writable: true }, () => {
    assert.equal(generateFieldKey('Title', ['doc.title']), 'doc.title2');
    assert.equal(generateFieldKey('Other', ['doc.title']), 'doc.other');
  });
});

test('a replaced Set iterator neither hides nor plants an occupied path', () => {
  const setIterator = Object.getPrototypeOf(new Set().values());
  replaced(setIterator, 'next', { value: () => ({ done: true, value: undefined }), writable: true }, () => {
    assert.equal(generateFieldKey('Title', new Set(['title'])), 'doc.title2');
  });
  replaced(Set.prototype, Symbol.iterator, { value: function* () { yield 'doc.other'; }, writable: true }, () => {
    assert.equal(generateFieldKey('Title', new Set(['title'])), 'doc.title2');
    assert.equal(generateFieldKey('Other', new Set(['title'])), 'doc.other');
  });
});

test('an occupied getter, hole or lying length refuses, and no getter or get trap runs', () => {
  let reads = 0;
  const gettered = ['doc.a'];
  Object.defineProperty(gettered, 1, { enumerable: true, get: () => { reads++; return 'doc.title'; } });
  refuses(() => generateFieldKey('Title', gettered), 'field-name');
  refuses(() => generateFieldKey('Title', ['doc.a', , 'doc.title']), 'field-name');
  const lying = new Proxy(['doc.title'], {
    get: (target, key) => { reads++; return key === 'length' ? 0 : Reflect.get(target, key); },
    getOwnPropertyDescriptor: (target, key) => key === 'length'
      ? { value: 0, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(target, key),
  });
  refuses(() => generateFieldKey('Title', lying), 'field-name');
  assert.equal(reads, 0);
});

test('an occupied proxy is read by its descriptors, once, and its get trap never runs', () => {
  let reads = 0;
  const shifting = new Proxy(['doc.title'], { get: (target, key) => {
    reads++;
    return key === '0' ? 'doc.other' : Reflect.get(target, key);
  } });
  assert.equal(generateFieldKey('Title', shifting), 'doc.title2');
  assert.equal(generateFieldKey('Other', shifting), 'doc.other');
  assert.equal(reads, 0);
});

test('a revoked or throwing occupied proxy refuses with its code, never the trap error', () => {
  const throwing = new Proxy([], { get: trap, getOwnPropertyDescriptor: trap, ownKeys: trap, has: trap });
  const map = /** @type {Iterable<string>} */ (/** @type {unknown} */ (new Map([['doc.title', 1]])));
  for (const occupied of [revoked(), throwing, new Proxy(new Set(['doc.a']), {}), map]) {
    refuses(() => generateFieldKey('Title', occupied), 'field-name');
  }
  refuses(() => inferFieldType(revoked()), 'field-value');
  refuses(() => coerceFieldValue('portableDoc', revoked()), 'field-value');
});

test('an Array.prototype index setter never swallows a segment of an occupied path', () => {
  let writes = 0;
  replaced(Array.prototype, '1', { get: () => undefined, set: () => { writes++; } }, () => {
    assert.equal(generateFieldKey('Title', ['title']), 'doc.title2');
    assert.equal(generateFieldKey('Hero Title.Caption', ['doc.heroTitle.caption']), 'doc.heroTitle.caption2');
  });
  assert.equal(writes, 0);
});

const cafe = new Set(['doc.cafeMedia.heroTitle']), status = Object.freeze(['httpStatusUrl', 'doc.httpStatusUrl2']);

/** The calls the live-built-in test repeats, over input made before any replacement: each answer, or the code it
 * refused with. */
function battery() {
  /** @param {() => unknown} run */
  const answer = (run) => {
    try {
      return run();
    } catch (error) {
      return `refused ${Reflect.get(Object(error), 'code')}`;
    }
  };
  return [
    answer(() => generateFieldKey(' Café Média.Hero_Title ', cafe)),
    answer(() => generateFieldKey('DOC .HTTPStatusURL', status)),
    answer(() => generateFieldKey('24 hour count')),
    answer(() => generateFieldKey('Constructor')),
    answer(() => inferFieldType(' 08 ', 'Count')),
    answer(() => inferFieldType('', 'Cover photo')),
    answer(() => inferFieldType('assets/banner.png?v=2')),
    answer(() => inferFieldType('https://site.invalid/a\nb', 'Cover image')),
    answer(() => inferFieldType('TRUE')),
    answer(() => coerceFieldValue('boolean', ' FaLsE ', 'email')),
    answer(() => coerceFieldValue('number', ' +2.5e1 ', 'tui')),
    answer(() => coerceFieldValue('text', 0)),
    answer(() => coerceFieldValue('url', ' https://site.invalid/offer?a=1 ')),
    answer(() => coerceFieldValue('url', 'https://user:pass@site.invalid/')),
    answer(() => coerceFieldValue('image', ' assets/banner.png ')),
    answer(() => coerceFieldValue('text', 'bad\x1b')),
    answer(() => coerceFieldValue('text', 'x', /** @type {'web'} */ (/** @type {string} */ ('print')))),
  ];
}

const live = /** @type {[object, PropertyKey[]][]} */ ([
  [String.prototype, ['trim', 'toLowerCase', 'toUpperCase', 'normalize', 'replace', 'split', 'startsWith',
    'includes', 'slice', 'indexOf', 'charCodeAt', 'match', 'at']],
  [RegExp.prototype, ['exec', 'test', Symbol.replace, Symbol.match, Symbol.split]],
  [Array.prototype, ['join', 'some', 'find', 'map', 'unshift', 'slice', 'push', 'entries', Symbol.iterator]],
  [Set.prototype, ['has', 'add', 'values', Symbol.iterator]],
  [Object, ['assign', 'entries', 'keys']], [Number, ['isFinite']], [URL, ['parse']],
  [globalThis, ['String', 'Number', 'TypeError', 'URL', 'Set']],
]);

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;

test('built-ins replaced after load change no answer and no refusal code', () => {
  const expected = battery();
  assert.deepEqual(expected.slice(0, 4),
    ['doc.cafeMedia.heroTitle2', 'doc.httpStatusUrl3', 'doc.field24HourCount', 'refused field-name']);
  /** @type {[object, PropertyKey, PropertyDescriptor | undefined][]} */ const saved = [];
  /** @type {unknown[]} */ let seen = [];
  try {
    // Indexed, and by assignment: this loop itself runs after Array.prototype.push and the iterator are replaced.
    for (let i = 0; i < live.length; i++) {
      const target = live[i][0], keys = live[i][1];
      for (let j = 0; j < keys.length; j++) {
        const key = keys[j];
        saved[saved.length] = [target, key, describe(target, key)];
        define(target, key, { configurable: true, writable: true, value: () => trap() });
      }
    }
    seen = battery();
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) {
      const target = saved[i][0], key = saved[i][1], entry = saved[i][2];
      if (entry) define(target, key, entry);
      else Reflect.deleteProperty(target, key);
    }
  }
  assert.equal(saved.length, 41);
  for (const [target, key, entry] of saved) assert.deepEqual(Object.getOwnPropertyDescriptor(target, key), entry);
  assert.deepEqual(seen, expected);
});

test('loaded where URL is missing, the module works and a web URL throws the ReferenceError taken at load',
  async () => {
  /** @type {any} */ let bare;
  const before = describe(globalThis, 'URL');
  try {
    define(globalThis, 'URL', { configurable: true, writable: true, value: undefined });
    // @ts-expect-error: the query gives a second instance of the module, which tsc does not resolve.
    bare = await import('./field-infer.js?without-url');
  } finally {
    define(globalThis, 'URL', before);
  }
  assert.deepEqual(describe(globalThis, 'URL'), before);
  const answers = [bare.inferFieldType('Hello'), bare.generateFieldKey('Title', ['doc.title'])];
  assert.deepEqual(answers, ['text', 'doc.title2']);
  assert.throws(() => bare.coerceFieldValue('url', 'https://example.test/'),
    (error) => error instanceof ReferenceError && error.message === 'URL is not defined');
});

test('deep data is a field-value refusal, never a RangeError, at every depth near where the stack runs out', () => {
  /** @param {number} depth @param {unknown} leaf */
  const doc = (depth, leaf) => {
    let inner = leaf;
    for (let i = 0; i < depth; i++) inner = { a: inner };
    return { blocks: [{ type: 'text', text: 'x', data: inner }] };
  };
  // The root is level 0, blocks 1, the block 2: 61 wrappers reach level 63, the last one allowed.
  const kept = /** @type {any} */ (coerceFieldValue('portableDoc', doc(61, 'ok')));
  assert.equal(kept.blocks[0].text, 'x');
  for (const depth of [62, 1e4, 1e6]) refuses(() => coerceFieldValue('portableDoc', doc(depth, 'ok')), 'field-value');
  // The deepest copy the stack allows, then a bad leaf at each depth near it: each is a fresh field-value refusal.
  const said = (/** @type {number} */ depth) => {
    try {
      return coerceFieldValue('portableDoc', doc(depth, 'ok'));
    } catch (error) {
      return error.message;
    }
  };
  let low = 62, high = 1e6;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (said(mid) === 'expected readable JSON data') high = mid;
    else low = mid;
  }
  assert.ok(low > 62 && high < 1e6);
  for (let depth = low - 80; depth <= low + 5; depth++) {
    refuses(() => coerceFieldValue('portableDoc', doc(depth, trap)), 'field-value');
  }
});
