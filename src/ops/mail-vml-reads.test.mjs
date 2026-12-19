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
const fill = ['#', '254365'].join('');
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

test('a getter on the options never runs: the accessor is refused as unreadable', () => {
  let runs = 0;
  const options = { ...button, get width() { runs++; return 180; } };
  assert.throws(() => buildMsoButton(options), unreadable);
  assert.throws(() => wrapMsoContainer('Body', { get kind() { runs++; return 'card'; } }), unreadable);
  assert.throws(() => auditVmlFallback('', { get surface() { runs++; return 'email'; } }), unreadable);
  assert.equal(runs, 0);
});

test('a proxy is read once: one key list and one descriptor per key, and no get trap', () => {
  const { proxy, traps } = counted({ ...button, width: 180, height: 40 });
  assert.equal(buildMsoButton(proxy), buildMsoButton({ ...button, width: 180, height: 40 }));
  assert.equal(traps.ownKeys, 1);
  assert.equal(traps.getOwnPropertyDescriptor, 4);
  assert.equal(traps.get, undefined);
  assert.equal(traps.total, 5);
});

test('an object reached twice in one call is read once', () => {
  const { proxy, traps } = counted({ a: 1 });
  assert.throws(() => buildMsoButton({ ...button, fillColor: proxy, textColor: proxy }), /six-digit theme swatch/);
  assert.equal(traps.ownKeys, 1);
  assert.equal(traps.getOwnPropertyDescriptor, 1);
  assert.equal(traps.total, 2);
});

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

test('only own options count: a planted Object.prototype member supplies nothing', () => {
  const keys = ['width', 'kind', 'surface', 'fillColor', 'heading', 'radius'];
  const values = [9, 'hero', 'web', 'x', '<b>', 3];
  try {
    for (let i = 0; i < keys.length; i++) {
      Object.defineProperty(Object.prototype, keys[i], { value: values[i], configurable: true, writable: true });
    }
    const html = wrapMsoContainer('Body', {});
    assert.match(html, /width:600px;/);
    assert.ok(!html.includes('<h1>'));
    assert.equal(buildMsoButton(button).includes('width:200px;height:44px;'), true);
    assert.equal(auditVmlFallback(buildMsoButton(button), 7).ok, true);
  } finally {
    for (let i = 0; i < keys.length; i++) delete Object.prototype[keys[i]];
  }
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

/** @type {[object, PropertyKey[]][]} */
const LIVE = [
  [String.prototype, ['replace', 'trim', 'trimEnd', 'toLowerCase', 'slice', 'startsWith', 'charCodeAt',
    'matchAll', 'toWellFormed']],
  [RegExp.prototype, ['exec', 'test', Symbol.replace, Symbol.matchAll, Symbol.match]],
  [Array.prototype, ['push', 'pop', 'splice', 'findIndex', 'includes', 'some', Symbol.iterator]],
  [Map.prototype, ['get', 'set', 'has', Symbol.iterator]],
  [Math, ['min', 'floor', 'round']],
  [Number, ['isInteger']],
  [URL, ['canParse']],
  [String, ['fromCodePoint']],
  [Reflect, ['apply', 'ownKeys', 'getOwnPropertyDescriptor', 'defineProperty']],
  [Object, ['hasOwn', 'freeze']],
];

test('replaced built-ins decide nothing: output and findings match the untouched run', () => {
  const box = { kind: 'hero', heading: 'A -- B', backgroundUrl: 'https://example.test/a.png?x=1&y=2',
    fillColor: fill };
  const markup = '<!--[if mso]><v:rect xmlns:v="x" stroked="f"><v:fill src="javascript:x"/></v:rect><![endif]-->' +
    '<div style="background:url(https://example.test/b.png)"><a href="https://e.test/x">Go &amp; &#x41;</a></div>';
  const expected = [buildMsoButton({ ...button, fillColor: fill }), wrapMsoContainer('Lead\r', box),
    JSON.stringify(auditVmlFallback(markup)), JSON.stringify(auditVmlFallback(buildMsoButton(button)))];
  /** @type {[object, PropertyKey, PropertyDescriptor | undefined][]} */ const saved = [];
  for (let i = 0; i < LIVE.length; i++) {
    const [owner, names] = LIVE[i];
    for (let j = 0; j < names.length; j++) saved[saved.length] = [owner, names[j],
      Object.getOwnPropertyDescriptor(owner, names[j])];
  }
  let calls = 0;
  try {
    for (let i = 0; i < saved.length; i++) {
      Object.defineProperty(saved[i][0], saved[i][1], { value: () => { calls++; throw new Error('replaced'); },
        configurable: true, writable: true });
    }
    const got = [buildMsoButton({ ...button, fillColor: fill }), wrapMsoContainer('Lead\r', box),
      JSON.stringify(auditVmlFallback(markup)), JSON.stringify(auditVmlFallback(buildMsoButton(button)))];
    for (let i = 0; i < saved.length; i++) Object.defineProperty(saved[i][0], saved[i][1], saved[i][2]);
    assert.deepEqual(got, expected);
  } finally {
    for (let i = 0; i < saved.length; i++) Object.defineProperty(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.equal(calls, 0);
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
