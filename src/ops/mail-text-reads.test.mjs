import { equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { escape } from './mail-markup.js';
import { MailRenderRefusal, optionalParagraph, paragraph, plain, refuse } from './mail-text.js';

const refused = (/** @type {() => unknown} */ run) => throws(run, MailRenderRefusal);
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = (/** @type {object} */ target) => {
  const r = Proxy.revocable(target, {});
  r.revoke();
  return r.proxy;
};

/** Runs `body` with `keys` planted on `owner`, then puts back what they replaced. @param {any} owner
 * @param {Record<PropertyKey, PropertyDescriptor>} keys @param {() => void} body */
function planted(owner, keys, body) {
  const names = Reflect.ownKeys(keys), before = names.map((name) => Object.getOwnPropertyDescriptor(owner, name));
  try {
    for (const name of names) Object.defineProperty(owner, name, { configurable: true, ...keys[name] });
    body();
  } finally {
    names.forEach((name, i) => {
      delete owner[name];
      if (before[i]) Object.defineProperty(owner, name, /** @type {PropertyDescriptor} */ (before[i]));
    });
  }
}
const value = (/** @type {unknown} */ v) => ({ value: v, writable: true });

/** A proxy over `target` that counts every get and descriptor read per key. @param {any} target
 * @param {Map<PropertyKey, number>} counts */
function counted(target, counts) {
  const bump = (/** @type {PropertyKey} */ key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, receiver) { bump(`get ${String(key)}`); return Reflect.get(t, key, receiver); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('a key planted on Object.prototype supplies no blocks, text or content', () => {
  planted(Object.prototype, { text: value('leak') }, () => refused(() => plain({})));
  planted(Object.prototype, { content: value('leak') }, () => refused(() => plain({ other: 1 })));
  planted(Object.prototype, { blocks: value(['leak']) }, () => {
    equal(plain({ text: 'own' }), 'own');
    equal(paragraph({ content: 'own' }), '<p dir="auto">own</p>');
  });
  planted(Object.prototype, { text: value('leak') }, () => equal(plain({ text: null, content: 'c' }), 'c'));
});

test('an index planted on Array.prototype fills no hole, in a list or in blocks', () => {
  planted(Array.prototype, { 1: value('leak') }, () => {
    equal(plain(['a', , 'c']), 'ac');
    equal(plain({ blocks: ['a', , 'c'] }), 'a\n\nc');
    equal(plain([[, 'x']]), 'x');
  });
});

test('a list root reads only its own places, never a record key or index planted on Object.prototype', () => {
  planted(Object.prototype, { blocks: value(['leak']), text: value('leak'), 0: value('leak') }, () => {
    equal(plain(['a', 'b']), 'ab');
    equal(plain([, 'b']), 'b');
    equal(plain([]), '');
  });
});

test('a getter supplies nothing and never runs; a setter planted on a prototype never runs', () => {
  let calls = 0;
  const getter = { get() { calls += 1; return 'got'; }, enumerable: true, configurable: true };
  refused(() => plain(Object.defineProperty({}, 'text', getter)));
  equal(plain(Object.defineProperty({ content: 'c' }, 'text', getter)), 'c');
  equal(plain(Object.defineProperty(['a', 'b'], 0, getter)), 'b');
  equal(plain({ blocks: Object.defineProperty(['a', 'b'], 1, getter) }), 'a\n');
  refused(() => plain(Object.defineProperty({ text: 'hidden' }, 'text', { enumerable: false })));
  equal(calls, 0);
  let set = 0;
  planted(Object.prototype, { code: { set() { set += 1; }, get() { return 'planted'; } } }, () => {
    /** @type {unknown} */ let error;
    try { refuse('mail-x', 'm'); } catch (thrown) { error = thrown; }
    ok(error instanceof MailRenderRefusal);
    equal(Object.getOwnPropertyDescriptor(error, 'code')?.value, 'mail-x');
  });
  equal(set, 0);
});

test('a hostile or revoked proxy is refused as content mail cannot carry, at the root or inside', () => {
  refused(() => plain(hostile()));
  refused(() => plain(revoked({ text: 'x' })));
  refused(() => plain(revoked(['x'])));
  refused(() => plain(['a', hostile()]));
  refused(() => plain({ blocks: revoked([]) }));
  refused(() => plain({ blocks: ['a', revoked({})] }));
  refused(() => plain({ text: hostile() }));
  refused(() => paragraph(hostile()));
  refused(() => optionalParagraph(revoked([])));
});

test('a list whose own length is not 0 to 65535 is refused, and nothing loops for ever', () => {
  const lying = (/** @type {unknown} */ length) => new Proxy([], {
    get: (t, key, r) => key === 'length' ? length : Reflect.get(t, key, r),
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value: length, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, key),
  });
  for (const length of [Infinity, -1, 1.5, 65536, 2 ** 32]) {
    refused(() => plain(lying(length)));
    refused(() => plain({ blocks: lying(length) }));
  }
  equal(plain(new Array(65535)), '');
});

test('content inside itself or nested past 64 levels is refused; 64 levels still read', () => {
  /** @type {any} */ const loop = {}; loop.text = loop;
  refused(() => plain(loop));
  /** @type {any[]} */ const list = []; list.push('a', list);
  refused(() => plain(list));
  /** @type {any} */ const blocks = { blocks: [] }; blocks.blocks.push(blocks);
  refused(() => plain(blocks));
  const nested = (/** @type {number} */ n) => {
    let v = /** @type {unknown} */ ('deep');
    for (let i = 0; i < n; i += 1) v = { text: v };
    return v;
  };
  equal(plain(nested(64)), 'deep');
  refused(() => plain(nested(65)));
});

test('a shared object is described once per key per call, never read with get, and joined once', () => {
  const counts = new Map(), shared = counted({ text: 'w', content: 'unused' }, counts);
  equal(plain([shared, { blocks: [shared, shared] }, { text: shared }]), 'ww\nww');
  equal(counts.get('text'), 1);
  equal(counts.get('blocks'), 1);
  equal(counts.get('content'), undefined);
  ok([...counts.keys()].every((key) => !String(key).startsWith('get ')));
  const leaf = new Map(), base = counted({ text: 'w' }, leaf);
  let tree = /** @type {unknown} */ (base);
  for (let i = 0; i < 19; i += 1) tree = [tree, tree];
  equal(plain(tree).length, 2 ** 19);
  equal(leaf.get('text'), 1);
  const listCounts = new Map(), list = counted(['a', 'b'], listCounts);
  equal(plain([list, list, { blocks: list }]), 'abab' + 'a\nb');
  equal(listCounts.get('length'), 1);
  equal(listCounts.get('0'), 1);
});

test('built-ins replaced after load change nothing', () => {
  planted(Array, { isArray: value(() => false) }, () => equal(plain(['a', { blocks: ['b', 'c'] }]), 'ab\nc'));
  planted(Number, { isFinite: value(() => false), isInteger: value(() => false) },
    () => equal(plain([1, ['x']]), '1x'));
  planted(Map.prototype, { get: value(() => 'leak'), set: value(() => {}) }, () => equal(plain({ text: 'm' }), 'm'));
  planted(Object, { getOwnPropertyDescriptor: value(() => ({ value: 'leak', enumerable: true })) },
    () => equal(plain({ content: 'own' }), 'own'));
  planted(Array.prototype, { map: value(() => ['leak']), join: value(() => 'leak') },
    () => equal(plain(['a', 'b']), 'ab'));
  planted(String.prototype, { replace: value(() => 'leak'), toString: value(() => 'leak') },
    () => equal(paragraph('<a & "b">'), '<p dir="auto">&lt;a &amp; &quot;b&quot;&gt;</p>'));
});

test('valid text reads as before, and paragraphs escape exactly as mail-markup.js does', () => {
  equal(plain(null), '');
  equal(plain(['a', null, 1, true, [false, { text: 0 }]]), 'a1truefalse0');
  equal(plain({ blocks: ['a', { content: 'b' }, null] }), 'a\nb\n');
  equal(plain({ text: undefined, content: 'c' }), 'c');
  equal(plain({ text: '', content: 'c' }), '');
  equal(plain({ blocks: 'not a list', text: 't' }), 't');
  equal(plain(Object.assign(Object.create(null), { text: 'np' })), 'np');
  for (const bad of [NaN, Infinity, 1n, Symbol('s'), () => 'f', {}, new String('s')]) refused(() => plain(bad));
  equal(optionalParagraph(undefined), '');
  equal(paragraph('a', ' style="x"'), '<p style="x" dir="auto">a</p>');
  let every = '';
  for (let code = 0; code < 0x10000; code += 1) every += String.fromCharCode(code);
  for (const text of [every, 'é𝄞 \ud800 tail \udc00', '<>&"\'\r\n']) {
    equal(paragraph(text), `<p dir="auto">${escape(text)}</p>`);
  }
});

test('words or escaped text past 1,000,000 code units are refused before they are joined', () => {
  /** @type {unknown} */ let diamond = 'x';
  for (let i = 0; i < 30; i += 1) diamond = { blocks: [diamond, diamond] };
  refused(() => plain(diamond));
  refused(() => paragraph(diamond));
  /** @type {unknown} */ let pairs = 'x';
  for (let i = 0; i < 30; i += 1) pairs = [pairs, pairs];
  refused(() => plain(pairs));
  equal(plain(['x'.repeat(999_999), 'y']).length, 1_000_000);
  refused(() => plain(['x'.repeat(999_999), 'yz']));
  equal(plain({ blocks: ['x'.repeat(500_000), 'y'.repeat(499_999)] }).length, 1_000_000);
  refused(() => plain({ blocks: ['x'.repeat(500_000), 'y'.repeat(500_000)] }));
  refused(() => plain('x'.repeat(1_000_001)));
  equal(paragraph('x'.repeat(1_000_000)).length, 1_000_000 + '<p dir="auto"></p>'.length);
  refused(() => paragraph('"'.repeat(166_667)));
  equal(paragraph('"'.repeat(166_666)).length, 999_996 + '<p dir="auto"></p>'.length);
});
