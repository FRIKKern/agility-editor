import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_VISITS } from './mail-render-read.js';
import { renderMailHtml } from './mail-render.js';

/** The renderer as a caller with arbitrary data may call it. */
const render = /** @type {(nodes: unknown, opts?: unknown) => string} */ (renderMailHtml);

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, create = Object.create;
const UNREADABLE = { code: 'mail-unreadable', message: 'mail nodes and options must be plain readable data' };
/** @typedef {Record<string, unknown> & { content: Record<string, unknown> }} Node */
/** @returns {Node[]} */
const nodes = () => [
  { id: 'headline', type: 'card', sourceType: 'heading', content: { level: 1, heading: 'Updates' } },
  { id: 'details', type: 'paragraph', content: { text: 'Coming soon' } },
  { id: 'next', type: 'button', sourceType: 'action', content: { href: '/next', label: 'Read more' } },
];
const CLEAN = render(nodes());

/** Runs `body` with `keys` planted on `target`, then puts back what they replaced, by an indexed loop.
 * @param {object} target @param {Record<PropertyKey, unknown>} keys @param {() => void} body */
function planted(target, keys, body) {
  const names = ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i++) before[i] = describe(target, names[i]);
  try {
    for (let i = 0; i < names.length; i++) {
      define(target, names[i], /** @type {PropertyDescriptor} */ ({ __proto__: null, value: keys[names[i]],
        writable: true, configurable: true }));
    }
    body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      const prior = before[i];
      if (prior) define(target, names[i], prior);
      else remove(target, names[i]);
    }
  }
}

/** A proxy over `target` that counts every trap, and how often each (trap, key) fired.
 * @param {object} target */
function counted(target) {
  const seen = new Map(), log = { traps: 0, twice: 0 };
  const note = (trap, key) => {
    log.traps++;
    const name = `${trap}:${String(key)}`;
    if (seen.has(name)) log.twice++;
    seen.set(name, true);
  };
  const proxy = new Proxy(target, {
    get: (t, k, r) => { note('get', k); return Reflect.get(t, k, r); },
    has: (t, k) => { note('has', k); return Reflect.has(t, k); },
    ownKeys: (t) => { note('ownKeys', ''); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => { note('describe', k); return Reflect.getOwnPropertyDescriptor(t, k); },
    getPrototypeOf: (t) => { note('proto', ''); return Reflect.getPrototypeOf(t); },
  });
  return { proxy, log };
}

/** An error's own code. @param {unknown} error */
const codeOf = (error) => /** @type {{ code?: unknown }} */ (error).code;
/** @param {() => unknown} run */
const unreadable = (run) => assert.throws(run, UNREADABLE);

test('a getter on a node, its content or an option never runs, and the call is one refusal', () => {
  let runs = 0;
  const getter = { get() { runs++; return 'x'; }, enumerable: true };
  const node = nodes();
  define(node[1].content, 'text', getter);
  unreadable(() => render(node));
  const list = nodes();
  define(list, 1, { ...getter, configurable: true });
  unreadable(() => render(list));
  unreadable(() => render(nodes(), define({}, 'sectionId', getter)));
  unreadable(() => render(nodes(), define({}, 'fallbacks', getter)));
  assert.equal(runs, 0);
});

test('every object is described once per call however many nodes and options share it', () => {
  const { proxy, log } = counted({ text: 'Shared words', extra: { deep: [1, 2] } });
  const list = nodes();
  list[1].content = proxy;
  list.push({ id: 'again', type: 'paragraph', content: proxy });
  const html = render(list, { pageUrl: proxy, bands: [] });
  assert.equal(log.twice, 0);
  assert.equal(log.traps, 3);
  assert.equal(html.split('Shared words').length, 3);
});

test('callable proxies and functions are refused before a trap fires', () => {
  let traps = 0;
  const trap = () => { traps++; return undefined; };
  const handler = { get: trap, ownKeys: () => { traps++; return []; }, getOwnPropertyDescriptor: trap,
    has: () => { traps++; return false; }, getPrototypeOf: () => { traps++; return null; } };
  const callable = new Proxy(function hidden() {}, handler);
  const list = nodes();
  list[1].content.text = callable;
  unreadable(() => render(list));
  unreadable(() => render(nodes(), callable));
  unreadable(() => render(nodes(), { bands: callable }));
  assert.throws(() => render(callable), { code: 'mail-empty' });
  assert.equal(traps, 0);
});

test('a revoked proxy or a throwing trap is our refusal, never what the trap threw', () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  unreadable(() => render(proxy));
  const mine = new Error('trap');
  const list = nodes();
  list[1].content = new Proxy({}, { ownKeys() { throw mine; } });
  assert.throws(() => render(list), (error) => error !== mine && codeOf(error) === 'mail-unreadable');
});

test('a list must be exactly its indexes and length before an item is described', () => {
  const stray = nodes();
  define(stray, 'extra', { value: 1, enumerable: true });
  unreadable(() => render(stray));
  const symbol = nodes();
  define(symbol, Symbol('s'), { value: 1 });
  unreadable(() => render(symbol));
  let fired = 0;
  const sparse = nodes();
  delete sparse[1];
  define(Array.prototype, 1, { get() { fired++; return nodes()[1]; }, configurable: true });
  try { unreadable(() => render(sparse)); } finally { delete Array.prototype[1]; }
  let described = 0;
  const lying = new Proxy(nodes(), {
    ownKeys: () => ['0', '1', '2', '7', 'length'],
    getOwnPropertyDescriptor: (t, k) => {
      if (k !== 'length') described++;
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  unreadable(() => render(lying));
  const missing = new Proxy(nodes(), {
    getOwnPropertyDescriptor: (t, k) => k === '1' ? undefined : Reflect.getOwnPropertyDescriptor(t, k),
  });
  unreadable(() => render(missing));
  assert.equal(fired, 0);
  assert.equal(described, 0);
});

test('no prototype supplies a field, and an own undefined is the default as before', () => {
  planted(Object.prototype, { level: 9, sourceType: 'mystery', boundFields: 7 }, () => {
    assert.equal(render(nodes()), CLEAN);
  });
  const own = nodes();
  own[0].content.level = 1;
  own[1].boundFields = undefined;
  assert.equal(render(own, { bands: undefined, sectionId: undefined }), CLEAN);
  const inherited = nodes();
  inherited[1].content = create({ text: 'Inherited' });
  const html = render(inherited);
  assert.ok(!html.includes('Inherited'));
  assert.ok(html.includes('<td data-block-id="details"><p dir="auto"></p></td>'), html);
});

const OURS = /\/mail-render(?:-read|-lists)?\.js:/;
/** Spies over `names` of `target` that note each call made straight from this module's files.
 * @param {object} target @param {string[]} names @param {string[]} hits */
function spies(target, names, hits) {
  /** @type {Record<string, unknown>} */ const out = {};
  for (let i = 0; i < names.length; i++) {
    const name = names[i], note = () => { if (OURS.test(`${new Error().stack}`.split('\n')[3])) hits.push(name); };
    out[name] = new Proxy(/** @type {Record<string, Function>} */ (target)[name], {
      apply: (t, self, args) => { note(); return Reflect.apply(t, self, args); },
      construct: (t, args, next) => { note(); return Reflect.construct(t, args, next); },
    });
  }
  return out;
}

test('built-ins replaced after load are never called from here, and a planted setter never runs', () => {
  const fallbacks = [], clean = [], hits = [];
  let sets = 0;
  const list = nodes();
  list[0].content.level = 2;
  list.push({ id: 'pair', type: 'card', sourceType: 'cards', content: { items: [{ title: 'A' }, { title: 'B' }] },
    boundFields: [], intent: { boundFieldRefs: ['note'] } });
  const before = render(list, { fallbacks: clean });
  planted(Array.prototype, spies(Array.prototype, ['map', 'join', 'find', 'push', 'filter'], hits), () => {
    planted(Array, spies(Array, ['from', 'isArray'], hits), () => {
      planted(Number, spies(Number, ['isInteger'], hits), () => planted(Object, spies(Object, ['keys', 'assign'],
        hits), () => planted(String.prototype, spies(String.prototype, ['startsWith', 'toWellFormed'], hits), () => {
        planted(globalThis, spies(globalThis, ['Set', 'TypeError'], hits), () => {
          assert.equal(render(list, { fallbacks }), before);
        });
      })));
    });
  });
  assert.deepEqual(hits, []);
  assert.equal(clean.length, 1);
  assert.deepEqual(fallbacks, clean);
  const broken = nodes();
  broken[0].content.level = 12;
  const keys = ['code', 'findings', 'finding'];
  for (let i = 0; i < keys.length; i++) define(TypeError.prototype, keys[i], { set() { sets++; }, configurable: true });
  try {
    assert.throws(() => render(broken), (error) => Object.hasOwn(/** @type {object} */ (error), 'code')
      && codeOf(error) === 'mail-heading' && Object.hasOwn(/** @type {object} */ (error), 'findings'));
  } finally {
    for (let i = 0; i < keys.length; i++) delete TypeError.prototype[keys[i]];
  }
  assert.equal(sets, 0);
});

test('the call budget counts memo hits: one shared object listed past the budget is refused', () => {
  const shared = {}, under = Math.floor(MAX_VISITS * 0.4), over = Math.floor(MAX_VISITS * 0.6);
  const fits = nodes();
  fits[1].content.extra = new Array(under).fill(shared);
  assert.equal(render(fits), CLEAN);
  const list = nodes();
  // The list's keys alone (0.6 of the budget) stay under it; the 0.6 of it in memo hits take the call over.
  list[1].content.extra = new Array(over).fill(shared);
  unreadable(() => render(list));
  const primitive = nodes();
  primitive[1].content.extra = new Array(MAX_VISITS).fill(0);
  unreadable(() => render(primitive));
});

/** A chain `height` objects deep, ending in `leaf`. @param {number} height @param {unknown} [leaf] */
function chain(height, leaf = {}) {
  let value = leaf;
  for (let i = 0; i < height; i++) value = { next: value };
  return value;
}

test('depth is capped on every path, memo reuse included, and on primitives too', () => {
  // nodes is depth 0, a node 1, its content 2, a content field 3.
  const deep = chain(MAX_DEPTH - 3), ok = nodes();
  ok[1].content.near = deep;
  assert.equal(render(ok), CLEAN);
  const later = nodes();
  later[1].content.near = deep;
  later[1].content.far = { a: { a: deep } };
  unreadable(() => render(later));
  const first = nodes();
  first[1].content.far = { a: { a: deep } };
  first[1].content.near = deep;
  unreadable(() => render(first));
  const fit = nodes(), leaf = nodes();
  fit[1].content.near = chain(MAX_DEPTH - 3, 1);
  assert.equal(render(fit), CLEAN);
  // The deepest object sits at MAX_DEPTH; only the number inside it is past the cap.
  leaf[1].content.near = chain(MAX_DEPTH - 2, 1);
  unreadable(() => render(leaf));
});

test('a cycle is refused, a shared object is copied once and kept shared', () => {
  const loop = nodes();
  loop[1].content.self = loop[1].content;
  unreadable(() => render(loop));
  const shared = { text: 'Twice' }, list = nodes();
  list[1].content = shared;
  list.push({ id: 'again', type: 'paragraph', content: shared });
  assert.equal(render(list).split('Twice').length, 3);
});

test('invalid inputs keep their refusal order', () => {
  assert.throws(() => render([]), { code: 'mail-empty' });
  assert.throws(() => render({ length: 1, 0: nodes()[0] }), { code: 'mail-empty' });
  assert.throws(() => render([], null), { code: 'mail-empty' });
  assert.throws(() => render(nodes(), null), TypeError);
  assert.equal(render(nodes(), 7), CLEAN);
  const empty = nodes();
  empty.push({ id: '', type: 'paragraph', content: {} });
  assert.throws(() => render(empty), { code: 'mail-node' });
});
