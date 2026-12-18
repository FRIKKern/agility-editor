// The link graph reads trees, contexts and graphs as own data, once per (object, key) per call, within a budget, and
// leans on no built-in a page can replace. Schema as in link-graph.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as linkGraph from './link-graph.js';

// Hostile inputs are no LinkGraph or DocSchema, so the calls take any value.
/** @type {any} */ const any = linkGraph;
const { extractLinkGraph, lowerLinkFootnotes, validateLinkGraph } = any;

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, SavedError = Error;
const schema = { type: 'page', fields: [{ name: 'related', type: 'url', title: 'Related' }] };

// Runs `fn` with each [target, key, descriptor] planted, then puts back what was there and Array.prototype.length.
// Plants are read by index, so a planted iterator cannot stop one being put back.
function planted(plants, fn) {
  const saved = [], length = describe(Array.prototype, 'length');
  for (let at = 0; at < plants.length; at += 1) saved[at] = describe(plants[at][0], plants[at][1]);
  try {
    for (let at = 0; at < plants.length; at += 1) {
      const entry = plants[at][2];
      define(plants[at][0], plants[at][1], 'value' in entry ? { configurable: true, writable: true, ...entry }
        : { configurable: true, ...entry });
    }
    return fn();
  } finally {
    for (let at = plants.length - 1; at >= 0; at -= 1) {
      if (saved[at]) define(plants[at][0], plants[at][1], saved[at]);
      else delete plants[at][0][plants[at][1]];
    }
    define(Array.prototype, 'length', length);
  }
}

// What `fn` returns, or what it throws.
function outcome(fn) {
  try {
    return fn();
  } catch (error) {
    return { threw: `${error?.name}: ${error?.message}` };
  }
}

// A proxy that counts every get and own-property read per key.
function counted(target) {
  const n = Object.create(null);
  const bump = (k) => { n[String(k)] = (n[String(k)] || 0) + 1; };
  const proxy = new Proxy(target, {
    get: (t, k, r) => (bump(k), Reflect.get(t, k, r)),
    getOwnPropertyDescriptor: (t, k) => (bump(k), Reflect.getOwnPropertyDescriptor(t, k)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
  });
  return { proxy, n };
}
const twice = (n) => Object.keys(n).filter((k) => n[k] > 1);
const thrower = (target = {}) => new Proxy(target, {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
});
const revoked = (target = {}) => {
  const r = Proxy.revocable(target, {});
  return r.revoke(), r.proxy;
};

test('Object.prototype supplies no field, and no Array.prototype setter sees an anchor or link', () => {
  let seen = 0;
  const got = planted([
    [Object.prototype, 'fields', { value: [{ name: 'related', type: 'url' }] }],
    [Array.prototype, '0', { set() { seen += 1; } }],
  ], () => outcome(() => {
    const graph = extractLinkGraph({ type: 'heading', id: 'top', blocks: [{ type: 'link', href: '#top' }] },
      { doc: { related: '/inherited' }, schema: {} });
    return { graph, findings: validateLinkGraph(graph), notes: lowerLinkFootnotes(graph).mail.length };
  }));
  assert.equal(seen, 0);
  assert.deepEqual(got, {
    graph: { anchors: [{ slug: 'top', path: 'id', owner: '' }],
      links: [{ href: '#top', path: 'blocks[0].href', owner: 'blocks[0]' }] },
    findings: [], notes: 1,
  });
});

test('replaced Map, Set, RegExp, String, Array, URL, JSON and clone members change no link, anchor or footnote', () => {
  const tree = { type: 'section', id: 'intro', blocks: [
    { type: 'action', href: '#intro' },
    { type: 'cards', slots: { b: { type: 'link', href: 'https://example.invalid' }, 'a b': { id: 'x' } } },
    { type: 'link', href: 'https://' }, { type: 'link', href: '#th%C3%A8me' }, { type: 'anchor', slug: 'thème' },
  ] };
  const run = () => {
    const graph = extractLinkGraph(tree, { doc: { related: '//elsewhere' }, schema });
    return { graph, findings: validateLinkGraph(graph), notes: lowerLinkFootnotes(graph) };
  };
  const want = run();
  const no = () => false, none = () => undefined;
  const got = planted([
    [Map.prototype, 'get', { value: none }], [Map.prototype, 'has', { value: () => true }],
    [Set.prototype, 'has', { value: () => true }], [Set.prototype, 'add', { value: none }],
    [RegExp.prototype, 'test', { value: no }], [RegExp.prototype, 'exec', { value: () => null }],
    [String.prototype, 'startsWith', { value: no }], [String.prototype, 'slice', { value: () => '' }],
    [Array.prototype, 'sort', { value() { return this.reverse(); } }],
    [Array.prototype, Symbol.iterator, { value: [][Symbol.iterator].bind([]) }],
    [URL, 'canParse', { value: () => true }], [JSON, 'stringify', { value: () => '""' }],
    [globalThis, 'structuredClone', { value: () => [] }], [globalThis, 'decodeURIComponent', { value: () => '' }],
    [Object, 'getOwnPropertyDescriptor', { value: none }], [Reflect, 'ownKeys', { value: () => [] }],
  ], () => outcome(run));
  assert.deepEqual(got, want);
  assert.deepEqual(want.findings.map(({ code, path }) => [code, path]),
    [['unsafe-url', 'blocks[2].href'], ['unsafe-url', 'doc.related']]);
});

test('each (object, key) is read once per call, and no getter on a context, graph or link runs', () => {
  const block = counted({ type: 'heading', id: 'top', anchor: 'top', binding: { field: 'related' } });
  const shared = counted({ type: 'link', href: '#top' }), slots = counted({ a: shared.proxy });
  const tree = counted({ blocks: [block.proxy, shared.proxy, shared.proxy], slots: slots.proxy });
  const graph = extractLinkGraph(tree.proxy, { doc: { related: '#top' }, schema });
  for (const { n } of [block, shared, slots, tree]) assert.deepEqual(twice(n), []);
  assert.deepEqual(graph.links.map(({ path }) => path),
    ['blocks[1].href', 'blocks[2].href', 'slots.a.href', 'doc.related']);
  let runs = 0;
  const getter = { get() { runs += 1; return []; }, enumerable: true };
  const context = define({ schema }, 'doc', getter);
  assert.deepEqual(extractLinkGraph([], context), { anchors: [], links: [] });
  const link = define({ path: 'p', owner: '' }, 'href', getter);
  assert.deepEqual(validateLinkGraph(define({ links: [link] }, 'anchors', getter)).map(({ code }) => code),
    ['unsafe-url']);
  assert.equal(runs, 0);
});

test('throwing and revoked proxies read as no value, never as a throw', () => {
  const tree = [thrower(), revoked(), { type: 'link', href: '/kept', binding: thrower() }, revoked([])];
  const results = [
    outcome(() => extractLinkGraph(tree, { doc: thrower(), schema })),
    outcome(() => extractLinkGraph({ slots: thrower() }, thrower())),
    outcome(() => extractLinkGraph({ blocks: [{ type: 'cards', slots: revoked() }] }, { schema: revoked() })),
    outcome(() => validateLinkGraph(thrower())), outcome(() => lowerLinkFootnotes(revoked())),
    outcome(() => validateLinkGraph({ anchors: [thrower()], links: revoked([]) })),
  ];
  assert.deepEqual(results, [
    { anchors: [], links: [{ href: '/kept', path: '[2].href', owner: '[2]' }] },
    { anchors: [], links: [] }, { anchors: [], links: [] }, [], { mail: [], tui: [] }, [],
  ]);
});

test('no slug, href or length is coerced, and a list is read only to 65535 items', () => {
  let coerced = 0;
  const hostile = { toString() { coerced += 1; return '#x'; }, valueOf() { coerced += 1; return 1; } };
  const graph = { anchors: [{ slug: hostile, path: 'a', owner: '' }],
    links: [{ href: hostile, path: 'p', owner: '' }] };
  assert.deepEqual(validateLinkGraph(graph).map(({ code, path }) => [code, path]), [['unsafe-url', 'p']]);
  const n = Object.create(null);
  const item = (k) => (n[String(k)] = 1, undefined);
  const long = (length) => new Proxy([], {
    get: (t, k) => k === 'length' ? length : item(k),
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? { value: length, writable: true } : item(k),
  });
  assert.deepEqual(extractLinkGraph({ blocks: long(hostile) }), { anchors: [], links: [] });
  assert.deepEqual(extractLinkGraph({ blocks: long(70000) }), { anchors: [], links: [] });
  assert.deepEqual(validateLinkGraph({ anchors: long(-1), links: long(70000) }), []);
  assert.equal(coerced, 0);
  assert.deepEqual(Object.keys(n), []);
});

test('nesting past the deepest level walked is not walked, and never overflows the stack', () => {
  /** @type {any} */ let tree = { type: 'link', href: '/deepest' };
  for (let at = 0; at < 100000; at += 1) tree = { blocks: [tree] };
  assert.deepEqual(outcome(() => extractLinkGraph(tree)), { anchors: [], links: [] });
});

test('a call stops reading once its budget is spent, before one more trap runs', () => {
  let traps = 0;
  const handler = {
    get: (t, k, r) => (traps += 1, Reflect.get(t, k, r)),
    getOwnPropertyDescriptor: (t, k) => (traps += 1, Reflect.getOwnPropertyDescriptor(t, k)),
  };
  const blocks = Array.from({ length: 65535 }, () => new Proxy({ type: 'text' }, handler));
  const graph = extractLinkGraph({ blocks });
  assert.deepEqual(graph, { anchors: [], links: [] });
  assert.ok(traps > 0 && traps <= 2 ** 20, `${traps} traps`);
});

test('cache hits, holes and primitives spend the budget too, so a list repeated in a list cannot read on', () => {
  const shared = Array(65535);
  const graph = extractLinkGraph([...Array(17).fill(shared), { type: 'link', href: '/after' }]);
  assert.deepEqual(graph, { anchors: [], links: [] });
});

test('a slot that is not enumerable holds nothing, as Object.keys leaves it out', () => {
  const slots = define({ shown: { type: 'link', href: '/shown' } }, 'hidden',
    { value: { type: 'link', href: '/hidden' } });
  assert.deepEqual(extractLinkGraph({ slots }).links.map(({ href, path }) => [href, path]),
    [['/shown', 'slots.shown.href']]);
});
