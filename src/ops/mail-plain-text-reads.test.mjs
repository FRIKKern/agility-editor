// mail-plain-text.js reads the document, fields and titles once per call as own data, with every built-in taken at
// load: a polluted prototype, a getter, a proxy that answers twice or lies, and a replaced built-in decide nothing.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailPlainText } from './mail-envelope.js';
import { plainText } from './mail-plain-text.js';

// Taken before a test plants something, so every planted member is put back with what was there.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty;
const arrayLength = describe(Array.prototype, 'length');
const site = ['https://plots', 'invalid'].join('.');

/** Runs `body` with `keys` planted on `owner` and returns what it gave, then puts back what they replaced.
 * @template T @param {object} owner @param {Record<PropertyKey, unknown>} keys @param {() => T} body @returns {T} */
function planted(owner, keys, body) {
  const names = ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i++) before[i] = describe(owner, names[i]);
  try {
    for (let i = 0; i < names.length; i++) define(owner, names[i], { ...describe(keys, names[i]), configurable: true });
    return body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      remove(owner, names[i]);
      if (before[i]) define(owner, names[i], before[i]);
    }
    // An index planted on Array.prototype grows its length; put that back too.
    if (owner === Array.prototype) define(Array.prototype, 'length', arrayLength);
  }
}

/** What `body` threw, or undefined. @param {() => unknown} body */
function thrown(body) {
  try { body(); } catch (error) { return error; }
  return undefined;
}

/** @param {unknown} error @param {string} code */
const refused = (error, code) => deepEqual([error?.constructor?.name, Reflect.get(Object(error), 'code')],
  ['OpRefused', code], `${error}`);

const words = (/** @type {string} */ text) => ({ type: 'paragraph', text });

test('a polluted Object.prototype supplies no link, type or block', () => {
  const sneak = { href: site, binding: { field: 'note' }, type: 'section', blocks: [words('x')] };
  const got = planted(Object.prototype, sneak, () => [plainText({ blocks: [words('Kept')] }, {}),
    plainText({ sections: [{ id: 's', blocks: [words('A')] }] }, {})]);
  deepEqual(got, ['Kept', 'A']);
});

test('a getter never runs, and an accessor in a list holds nothing', () => {
  let runs = 0;
  const block = { type: 'paragraph', get text() { runs++; return 'Got'; } };
  const list = [words('A'), words('B')];
  define(list, 0, { get() { runs++; return words('Got'); }, enumerable: true, configurable: true });
  equal(plainText({ blocks: [block, words('Kept')] }, {}), 'Kept');
  equal(plainText({ blocks: list }, {}), 'B');
  equal(runs, 0);
});

test('a proxy is described once per key and never asked through get', () => {
  /** @type {Record<string, number>} */ const asked = { __proto__: null };
  let gets = 0, turn = 0;
  const node = new Proxy({ type: 'paragraph', text: 'Once', href: '#s' }, {
    get(target, key) { gets++; return key === 'text' ? `turn ${turn++}` : Reflect.get(target, key); },
    getOwnPropertyDescriptor(target, key) { asked[String(key)] = (asked[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  equal(plainText({ blocks: [node, node] }, {}), 'Once\n\nOnce');
  deepEqual([gets, { ...asked }], [0, { type: 1, text: 1, href: 1 }]);
});

test('a list whose length disagrees with its keys, or with a hole, is no list', () => {
  const lying = new Proxy([], {
    ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (target, key) => key === '0'
      ? { value: words('Hidden'), enumerable: true, writable: true, configurable: true }
      : Reflect.getOwnPropertyDescriptor(target, key),
  });
  refused(thrown(() => plainText({ blocks: lying }, {})), 'mail-blocks');
  const holed = [, words('Kept')];
  const got = planted(Array.prototype, { 0: words('Planted') }, () => [thrown(() => plainText({ blocks: holed }, {})),
    plainText({ blocks: [{ type: 'doc', content: holed }] }, {})]);
  refused(got[0], 'mail-blocks');
  equal(got[1], '');
  equal(Array.prototype.length, 0);
});

test('a revoked or throwing proxy is no data, refused at the root and left out below it', () => {
  const r = Proxy.revocable({ blocks: [] }, {});
  r.revoke();
  refused(thrown(() => plainText(r.proxy, {})), 'mail-blocks');
  const trap = () => { throw new Error('trap'); };
  const hostile = new Proxy({}, { get: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, has: trap });
  const gone = Proxy.revocable({}, {});
  gone.revoke();
  equal(plainText({ blocks: [hostile, words('Kept'), gone.proxy] }, hostile), 'Kept');
});

test('replaced Array, String, Set and RegExp members decide nothing', () => {
  const doc = { blocks: [words('One\r\ntwo'), { type: 'ordered-list', items: [words('a\nb'), words('c')] },
    { type: 'cards', items: [{ title: 'Card', body: 'Body' }] }, { type: 'action', label: 'Go', href: '#' }] };
  // A bare fragment keeps its words, as main reads it: no link to the top of the page is left out.
  const want = 'One\ntwo\n\n1. a\n   b\n2. c\n\nCard\nBody\n\nGo';
  const wrong = () => 'PLANTED', never = () => { throw new Error('live built-in'); };
  const got = planted(Array.prototype, { map: never, filter: never, join: wrong, some: never, find: never },
    () => planted(String.prototype, { trim: wrong, trimEnd: wrong, repeat: wrong, replace: wrong },
      () => planted(Set.prototype, { has: never, add: never, delete: never },
        () => planted(RegExp.prototype, { test: never }, () => planted(Array, { isArray: never },
          () => [renderMailPlainText(doc), plainText(doc, {})])))));
  deepEqual(got, [want, want]);
});

test('replaced Reflect, Object and global built-ins decide nothing', () => {
  const never = () => { throw new Error('live built-in'); };
  const reflect = { apply: never, ownKeys: never, getOwnPropertyDescriptor: never, defineProperty: never };
  const got = planted(Reflect, reflect, () => planted(Object, { keys: never, create: never, hasOwn: never },
      () => planted(globalThis, { String: never, Number: never, Boolean: never, Map: never, Set: never },
        () => plainText({ blocks: [words('Kept'), { type: 'quote', text: 'Q', attribution: 'Me' }] }, {}))));
  equal(got, 'Kept\n\nQ\n— Me');
});

test('a revoked proxy, null or a list among the field titles is left out; the valid one still names the field', () => {
  const r = Proxy.revocable({ name: 'note', title: 'Gone' }, {});
  r.revoke();
  const titles = [r.proxy, null, ['note'], { name: 'note', title: 'Note' }];
  const doc = { blocks: [{ type: 'action', label: 'Go', binding: { field: 'note' } }] };
  deepEqual([plainText(doc, {}, titles), renderMailPlainText(doc, titles)],
    ['[Note: no value yet]', '[Note: no value yet]']);
});
