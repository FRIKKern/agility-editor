// Edges of the VML options reader: a list given as the options is read whole, symbol keys are read like any other,
// the call's other arguments share its budget, and a replaced global constructor decides nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './mail-vml.js';
import { MAX_DEPTH, vmlReader } from './mail-vml-read.js';

// The API under hostile input: every argument is whatever a caller may pass.
/** @type {(input: unknown, options?: unknown) => { ok: boolean, findings: unknown[] }} */
const auditVmlFallback = /** @type {never} */ (typed.auditVmlFallback);
/** @type {(options?: unknown) => string} */
const buildMsoButton = /** @type {never} */ (typed.buildMsoButton);
/** @type {(text: unknown, options?: unknown) => string} */
const wrapMsoContainer = /** @type {never} */ (typed.wrapMsoContainer);

const button = { href: 'https://example.test/start', label: 'Get started' };
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError &&
  /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'vml-unreadable';
/** A list `depth` levels deep, `leaf` innermost. @param {number} depth @param {unknown} leaf */
function nested(depth, leaf) {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}
/** Each API, called with `options` as its options. @param {unknown} options */
const calls = (options) => [() => wrapMsoContainer('Body', options), () => auditVmlFallback('', options)];

test('a list given as the options is read whole: a cycle, a function or too deep a list is refused', () => {
  /** @type {unknown[]} */ const cyclic = [];
  cyclic[0] = cyclic;
  const deep = [nested(MAX_DEPTH + 1, 1), nested(MAX_DEPTH + 1, null)];
  const refused = [cyclic, [1, () => {}], [{ a: [cyclic] }], ...deep];
  for (const options of refused) {
    for (const call of calls(options)) assert.throws(call, unreadable);
  }
  assert.throws(() => buildMsoButton(cyclic), unreadable);
  // A readable list still names no options: every default holds.
  assert.equal(wrapMsoContainer('Body', nested(MAX_DEPTH, 1)), wrapMsoContainer('Body'));
  assert.equal(auditVmlFallback('', [{ surface: 'web' }]).ok, false);
});

test('symbol keys are read like any other: a symbol-keyed cycle or accessor is refused, no getter runs', () => {
  let runs = 0;
  const loop = /** @type {Record<symbol, unknown>} */ ({});
  loop[Symbol('self')] = loop;
  const getter = { get [Symbol('get')]() { runs++; return 1; } };
  for (const options of [loop, getter, { extra: loop }, { extra: [getter] }]) {
    for (const call of calls(options)) assert.throws(call, unreadable);
    assert.throws(() => buildMsoButton({ ...button, extra: options }), unreadable);
  }
  assert.equal(runs, 0);
  const key = Symbol('kept');
  const copy = /** @type {Record<symbol, unknown>} */ (vmlReader().copy({ [key]: { a: 1 } }));
  assert.equal(Object.getPrototypeOf(copy[key]), null);
  assert.deepEqual({ ...(/** @type {object} */ (copy[key])) }, { a: 1 });
});

test('the other arguments are visited on the same budget: a callable text or markup runs no trap', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps++; return undefined; } });
  const callable = new Proxy(function text() {}, handler);
  assert.throws(() => wrapMsoContainer(callable), unreadable);
  assert.throws(() => wrapMsoContainer(callable, { kind: 'card' }), unreadable);
  assert.throws(() => auditVmlFallback(callable), unreadable);
  assert.throws(() => auditVmlFallback(callable, 'primitive options'), unreadable);
  assert.equal(traps, 0);
  // A non-string, non-callable markup is still no markup, read no further than its type.
  const object = new Proxy({}, handler);
  assert.equal(auditVmlFallback(object).ok, false);
  assert.throws(() => wrapMsoContainer(object), /Expected XML-compatible text/);
  assert.equal(traps, 0);
});

const GLOBALS = ['Boolean', 'Number', 'String', 'Array', 'Object', 'Map', 'WeakMap', 'RegExp', 'URL', 'Reflect',
  'Math', 'JSON', 'Symbol', 'parseInt', 'TypeError', 'RangeError', 'Error'];

test('replaced global constructors and functions decide nothing', () => {
  const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, stringify = JSON.stringify;
  const html = buildMsoButton(button) + wrapMsoContainer('Lead', { kind: 'hero', heading: 'A' });
  const expected = [html, stringify(auditVmlFallback(html)), stringify(auditVmlFallback(`${html}<v:x>`))];
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  for (let i = 0; i < GLOBALS.length; i++) saved[i] = describe(globalThis, GLOBALS[i]);
  let calls = 0;
  /** @type {string[]} */ let got = [];
  try {
    for (let i = 0; i < GLOBALS.length; i++) {
      define(globalThis, GLOBALS[i], { value: () => { calls++; return true; }, configurable: true, writable: true });
    }
    const built = buildMsoButton(button) + wrapMsoContainer('Lead', { kind: 'hero', heading: 'A' });
    got = [built, stringify(auditVmlFallback(built)), stringify(auditVmlFallback(`${built}<v:x>`))];
  } finally {
    for (let i = 0; i < GLOBALS.length; i++) {
      define(globalThis, GLOBALS[i], /** @type {PropertyDescriptor} */ (saved[i]));
    }
  }
  assert.deepEqual(got, expected);
  assert.equal(calls, 0);
});
