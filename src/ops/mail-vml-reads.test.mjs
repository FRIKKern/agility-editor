// The VML builders and auditor read their options once, as own data, and run on built-ins taken at load: no getter,
// trap, planted prototype member or replaced String, RegExp, Math, Number, Map or URL member decides what they build.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './mail-vml.js';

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

/** A proxy over `target` that counts every trap, by name. */
function counted(target) {
  const traps = { __proto__: null, total: 0 };
  const handler = new Proxy({}, {
    get(_, name) {
      return (...args) => {
        traps.total++;
        traps[name] = (traps[name] ?? 0) + 1;
        return Reflect[name](...args);
      };
    },
  });
  return { proxy: new Proxy(target, handler), traps };
}

test('a callable proxy, as options or inside them, is refused before any trap runs', () => {
  const { proxy, traps } = counted(function options() {});
  assert.throws(() => buildMsoButton(proxy), unreadable);
  assert.throws(() => wrapMsoContainer('Body', proxy), unreadable);
  assert.throws(() => auditVmlFallback('', proxy), unreadable);
  assert.throws(() => buildMsoButton({ ...button, label: proxy }), unreadable);
  assert.throws(() => auditVmlFallback(proxy), unreadable);
  assert.throws(() => wrapMsoContainer(proxy, {}), unreadable);
  assert.equal(traps.total, 0);
});

test('a trap that throws is the one refusal, never what the trap threw', () => {
  const hostile = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.throws(() => buildMsoButton(hostile), unreadable);
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => wrapMsoContainer('Body', proxy), unreadable);
});

test('copies have no prototype, and a prototype-less value never reaches a template', () => {
  const bare = Object.create(null);
  assert.throws(() => buildMsoButton({ ...button, label: bare }), /Expected XML-compatible text/);
  assert.throws(() => buildMsoButton({ ...button, href: bare }), /Unsafe email URL/);
  assert.throws(() => wrapMsoContainer('Body', { kind: bare }), /Unknown container kind/);
  assert.throws(() => wrapMsoContainer('Body', { surface: bare }), RangeError);
  assert.throws(() => auditVmlFallback('', { surface: [bare] }), RangeError);
});

test('an own undefined option takes its default, as a missing one does', () => {
  const html = buildMsoButton({ ...button, width: undefined, height: undefined, radius: undefined });
  assert.equal(html, buildMsoButton(button));
  const box = wrapMsoContainer('Lead', { kind: 'hero', height: undefined, surface: undefined });
  assert.equal(box, wrapMsoContainer('Lead', { kind: 'hero' }));
});

test('planted Array.prototype and Object.prototype indexes and setters never run', () => {
  const markup = buildMsoButton(button) + wrapMsoContainer('Body', { heading: 'Hi' }) + '<v:x>';
  const expected = JSON.stringify(auditVmlFallback(markup));
  let fired = 0;
  const keys = ['0', '1', '2', '-1', 'groups', 'index'];
  try {
    for (let i = 0; i < keys.length; i++) {
      for (const owner of [Array.prototype, Object.prototype]) {
        Object.defineProperty(owner, keys[i], { get() { fired++; }, set() { fired++; }, configurable: true });
      }
    }
    const audit = auditVmlFallback(markup);
    assert.equal(JSON.stringify(audit), expected);
    assert.throws(() => buildMsoButton({ ...button, extra: [, 'hole'] }), unreadable);
    assert.equal(wrapMsoContainer('Body', { extra: [[1, 2], { a: [] }] }).length > 0, true);
  } finally {
    for (let i = 0; i < keys.length; i++) {
      delete Array.prototype[keys[i]];
      delete Object.prototype[keys[i]];
    }
  }
  assert.equal(fired, 0);
});
