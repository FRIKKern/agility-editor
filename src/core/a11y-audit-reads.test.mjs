// The audit reads its view and options as own data, once per call, on built-ins taken at load: getters, planted
// prototype keys, lying lists, proxies, cycles, deep chains and swapped built-ins change no finding and throw nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUniversalA11y } from './a11y-audit.js';

/** @typedef {Parameters<typeof auditUniversalA11y>[1]} Options */
/** @typedef {{ id: string, type: string, blocks?: Node[] }} Node */

/** @param {unknown} doc @param {unknown} [opts] */
const codes = (doc, opts) => auditUniversalA11y(doc, /** @type {Options} */ (opts)).issues
  .map(({ blockId, code }) => `${blockId}:${code}`);

/** Plants `keys` as getters on `proto`, counting reads, runs `body`, and removes them again.
 * @param {object} proto @param {string[]} keys @param {(reads: string[]) => void} body */
function planted(proto, keys, body) {
  /** @type {string[]} */ const reads = [];
  for (const key of keys) {
    Object.defineProperty(proto, key, { configurable: true, get() { reads.push(key); return 'planted'; } });
  }
  try {
    body(reads);
  } finally {
    for (const key of keys) Reflect.deleteProperty(proto, key);
  }
  for (const key of keys) assert.equal(Object.hasOwn(proto, key), false);
}

const KEYS = ['blocks', 'level', 'heading', 'text', 'content', 'child', 'alt', 'description', 'src', 'label',
  'ariaLabel', 'tabIndex', 'tabindex', 'focusTrap', 'disabled', 'focusable', 'required', 'readonly', 'readOnly',
  'field', 'mode', 'binding', 'surface', 'requireH1', 'schema', 'fields', 'name', 'interactive', 'role'];

test('a key planted on Object.prototype is never read', () => {
  const doc = { blocks: [{ id: 'h', type: 'heading' }, { id: 'pic', type: 'image', content: { kind: 'x' } },
    { id: 'go', type: 'button', binding: 'loose' }] };
  /** @type {string[]} */ let found = [], read = [];
  planted(Object.prototype, KEYS, (reads) => {
    found = codes(doc, {});
    read = [...reads];
  });
  assert.deepEqual(found, ['go:binding-path', 'go:unlabelled-control', 'h:empty-heading', 'pic:missing-alt']);
  assert.deepEqual(read, []);
});

test('getters and setters on the view or options never run', () => {
  let ran = 0;
  const trap = { get() { ran += 1; return 'Shown'; }, enumerable: true, configurable: true };
  const block = Object.defineProperty({ id: 'pic', type: 'image' }, 'alt', trap);
  const opts = Object.defineProperty({}, 'surface', trap);
  assert.deepEqual(codes({ blocks: [block] }, opts), ['pic:missing-alt']);
  assert.equal(ran, 0);
});

test('a list whose length lies, holds extra keys or a getter item is no list', () => {
  const good = { id: 'go', type: 'button', text: 'Go' };
  const hiding = new Proxy([{}], { get: (t, k) => (k === 'length' ? 0 : Reflect.get(t, k)) });
  assert.deepEqual(codes({ blocks: hiding }), ['null:invalid-block']);
  const shorter = new Proxy([good], { getOwnPropertyDescriptor: (t, k) => (k === 'length'
    ? { value: 0, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k)) });
  const named = Object.assign([good], { extra: 1 });
  const symbol = Object.assign([good], { [Symbol('x')]: 1 });
  const getter = Object.defineProperty([], '0', { get: () => good, enumerable: true, configurable: true });
  const hidden = new Proxy([good, good], { ownKeys: () => ['0', 'length'] });
  for (const blocks of [shorter, named, symbol, getter, hidden]) {
    assert.deepEqual(codes({ blocks }), ['null:invalid-blocks'], 'refused');
  }
  assert.deepEqual(codes({ blocks: [good] }), []);
});

test('revoked and throwing proxies are unreadable, never a raw TypeError', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.deepEqual(codes(proxy), ['null:invalid-blocks']);
  assert.deepEqual(codes({ blocks: proxy }), ['null:invalid-blocks']);
  assert.deepEqual(codes({ blocks: [proxy, throwing] }), ['null:invalid-block', 'null:invalid-block']);
  assert.deepEqual(codes({ blocks: [{ id: 'f', type: 'section', binding: proxy }] }), ['f:binding-path']);
  assert.deepEqual(codes({ blocks: [{ id: 'go', type: 'button', text: 'Go' }] }, proxy), []);
});

test('each object is described once, even when shared', () => {
  /** @type {Record<string, number>} */ const seen = {};
  const counted = (/** @type {object} */ target, /** @type {string} */ name) => new Proxy(target, {
    getOwnPropertyDescriptor(t, k) {
      seen[`${name}.${String(k)}`] = (seen[`${name}.${String(k)}`] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  const shared = counted({ id: 'go', type: 'button', text: 'Go' }, 'block');
  const doc = counted({ blocks: counted([shared, shared], 'list') }, 'doc');
  auditUniversalA11y(doc);
  assert.ok(Object.keys(seen).length > 0);
  for (const [key, count] of Object.entries(seen)) assert.equal(count, 1, key);
});

test('cycles and deep or shared chains stop at the depth cap without throwing', () => {
  /** @type {Node} */ const loop = { id: 'loop', type: 'section' };
  loop.blocks = [loop];
  assert.deepEqual(codes({ blocks: [loop] }), ['loop:invalid-block']);
  /** @type {Node} */ let deep = { id: 'leaf', type: 'section' };
  for (let i = 0; i < 5000; i += 1) deep = { id: `n${i}`, type: 'section', blocks: [deep] };
  assert.ok(codes({ blocks: [deep] }).length > 0);
  // A shared chain copied whole near the top is copied again, cut at the cap, where its height would pass it.
  /** @type {Node} */ let shared = { id: 's0', type: 'section' };
  for (let i = 1; i < 20; i += 1) shared = { id: `s${i}`, type: 'section', blocks: [shared] };
  /** @type {Node} */ let chain = { id: 'd0', type: 'section', blocks: [shared] };
  for (let i = 1; i < 20; i += 1) chain = { id: `d${i}`, type: 'section', blocks: [chain] };
  assert.deepEqual(codes({ blocks: [shared, chain] }), ['s9:invalid-block']);
  /** @type {Node} */ let dag = { id: 'base', type: 'section' };
  for (let i = 0; i < 8; i += 1) dag = { id: `g${i}`, type: 'section', blocks: [dag, dag] };
  assert.deepEqual(codes({ blocks: [dag] }), []);
});

test('null-prototype values are never coerced', () => {
  const bare = Object.create(null);
  assert.throws(() => auditUniversalA11y({ blocks: [] }, { surface: bare }), RangeError);
  const doc = { blocks: [{ id: 'f', type: 'input', label: 'Mail', binding: { field: bare, mode: bare },
    tabIndex: bare }] };
  assert.deepEqual(codes(doc), ['f:binding-path', 'f:invalid-tab-index']);
});
