import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeMailMarkup } from './mail-sanitize.js';
import { sanitizeReader } from './mail-sanitize-read.js';

/** @typedef {{ html: string, findings: readonly unknown[], ok: boolean }} Result */
/** The sanitizer as a caller with arbitrary data may call it. */
const clean = /** @type {(input: unknown, options?: unknown) => Result} */ (sanitizeMailMarkup);

const define = Object.defineProperty, ownKeys = Reflect.ownKeys;
const REFUSED = Object.freeze({ html: '', removed: 0, ok: false, findings: [
  { code: 'mail-options', path: 'options', message: 'Expected options as plain readable data' }] });
const STYLE = ['sty', 'le'].join('');
const HTML = '<p title="a &amp; b">Lead</p><a href="https://example.invalid/x">Read</a>' +
  '<img src="https://assets.example.invalid/i.png" alt="Item"><span data-field-ref="item.text">x</span>' +
  `<p ${STYLE}="font-weight: bold; position: absolute">y</p><${STYLE}>p { font-weight: bold } x{y}</${STYLE}>` +
  '<!--[if mso]><table><tr><td>z</td></tr></table><![endif]--><script>gone</script><p>&#65;</p>';
const LINKS = () => ({ allowedLinkOrigins: ['https://example.invalid'] });
const PLAIN = clean(HTML);

/** A proxy over `target` that counts every trap, and how often each (trap, key) fired.
 * @param {object} target @param {ProxyHandler<object>} [over] */
function counted(target, over = {}) {
  const seen = new Set(), log = { traps: 0, twice: 0, keys: /** @type {string[]} */ ([]) };
  /** @param {string} trap @param {unknown} key */
  const note = (trap, key) => {
    log.traps++;
    const name = `${trap}:${String(key)}`;
    log.keys.push(name);
    if (seen.has(name)) log.twice++;
    seen.add(name);
  };
  /** @typedef {(...args: unknown[]) => unknown} Trap */
  /** @type {Record<string, Trap>} */ const handler = {}, extra = /** @type {Record<string, Trap>} */ (over);
  const real = /** @type {Record<string, Trap>} */ (/** @type {unknown} */ (Reflect));
  for (const trap of ['get', 'has', 'ownKeys', 'apply', 'construct', 'getOwnPropertyDescriptor', 'getPrototypeOf',
    'set', 'defineProperty', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']) {
    handler[trap] = (...args) => {
      note(trap, trap === 'ownKeys' || trap === 'getPrototypeOf' ? '' : args[1]);
      return Reflect.apply(extra[trap] ?? real[trap], undefined, args);
    };
  }
  return { proxy: new Proxy(target, /** @type {ProxyHandler<object>} */ (handler)), log };
}

const runs = { count: 0 };
const getter = () => ({ enumerable: true, get() { runs.count++; return ['https://example.invalid']; } });

test('a getter on an option or in an origin list never runs, and the call keeps nothing', () => {
  assert.deepEqual(clean(HTML, define({}, 'allowedLinkOrigins', getter())), REFUSED);
  assert.deepEqual(clean(HTML, { allowedAssetOrigins: define([], 0, getter()) }), REFUSED);
  assert.deepEqual(clean(HTML, { extra: { deep: define({}, 'x', getter()) } }), REFUSED);
  assert.equal(runs.count, 0);
});

test('every object is described once per call, however many options share it', () => {
  const origins = () => ['https://example.invalid', 'https://assets.example.invalid'];
  const want = clean(HTML, { allowedLinkOrigins: origins(), allowedAssetOrigins: origins() });
  const list = counted(origins());
  const options = counted({ allowedLinkOrigins: list.proxy, allowedAssetOrigins: list.proxy, again: [list.proxy] });
  assert.deepEqual(clean(HTML, options.proxy), want);
  assert.equal(options.log.twice, 0);
  assert.equal(list.log.twice, 0);
  assert.equal(list.log.keys.filter((k) => k === 'ownKeys:').length, 1);
  assert.equal(options.log.keys.some((k) => k.startsWith('get:')), false);
});

test('an origin list must be whole before an item is described', () => {
  const short = counted(['https://example.invalid', 'x'], { ownKeys: () => ['0', 'length'] });
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: short.proxy }), REFUSED);
  assert.equal(short.log.keys.some((k) => k.startsWith('getOwnPropertyDescriptor:0')), false);
  const extra = counted(['https://example.invalid'], { ownKeys: () => ['0', 'length', 'x'] });
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: extra.proxy }), REFUSED);
  assert.equal(extra.log.keys.some((k) => k.startsWith('getOwnPropertyDescriptor:0')), false);
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: [, 'https://example.invalid'] }), REFUSED);
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: Object.create(Array.prototype) }), REFUSED);
});

test('an own undefined is no option, a hidden one is kept, and a listed key with no descriptor is unreadable', () => {
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: undefined }), PLAIN);
  const lying = counted(LINKS(), { ownKeys: (t) => [...Reflect.ownKeys(t), 'allowedAssetOrigins'] });
  assert.deepEqual(clean(HTML, lying.proxy), REFUSED);
  const hidden = clean(HTML, define({}, 'allowedLinkOrigins', { value: [], enumerable: false }));
  assert.deepEqual(hidden, clean(HTML, { allowedLinkOrigins: [] }), 'a hidden allowlist still holds');
  assert.notDeepEqual(hidden, PLAIN);
  for (const none of [null, 5, 'x', [], undefined]) assert.deepEqual(clean(HTML, none), PLAIN, String(none));
});

test('a reader that found an object unreadable answers the same again with no second trap', () => {
  const failing = counted({}, { ownKeys: () => { throw new Error('trap'); } });
  const reader = sanitizeReader();
  assert.equal(reader.read(failing.proxy), reader.unread);
  const after = failing.log.traps;
  assert.equal(reader.read(failing.proxy), reader.unread);
  assert.equal(failing.log.traps, after);
  const accessor = counted(define({}, 'x', getter()));
  assert.equal(reader.read(accessor.proxy), reader.unread);
  const once = accessor.log.traps;
  assert.equal(reader.read({ again: accessor.proxy }), reader.unread);
  assert.equal(accessor.log.traps, once);
  assert.equal(runs.count, 0);
});

test('an origin list is matched by its own items only, and an object item never throws', () => {
  const odd = clean(HTML, { allowedLinkOrigins: [{ toString: null }, Object.create(null), 7] });
  assert.equal(odd.html.includes('href'), false);
  assert.deepEqual(clean(HTML, { allowedLinkOrigins: 'https://example.invalid' }).html, clean(HTML,
    { allowedLinkOrigins: [] }).html);
});
