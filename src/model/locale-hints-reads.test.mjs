import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditLocaleFit, estimateExpansion, resolveLocaleHints } from './locale-hints.js';

const items = [
  { id: 'tight', text: 'Continue', columns: 11 },
  { id: 'body', text: '12345\r\nAB\tCDE', columns: 6, lines: 3 },
  { id: 'grid', text: '保存先', columns: 3, lines: 2, localized: true },
];

/** Every answer the module gives for a fixed set of inputs, so a run under a hostile page can be compared. */
const answers = () => ({
  hints: [resolveLocaleHints('  ZH_hANT_tw_U_NU_HANIDEC_X_HEBR  '), resolveLocaleHints('qps-plocm'),
    resolveLocaleHints('ar', { surface: 'mail', pseudo: true }), resolveLocaleHints('sl-rozaj-rozaj')],
  web: estimateExpansion('é👩🏽‍💻‏\r\n界𠮷 z', 'de'),
  tui: estimateExpansion('A한ｱ保存', 'ja', { surface: 'tui' }),
  fit: [auditLocaleFit({ locale: 'de-DE', items }), auditLocaleFit({ locale: 'ja', surface: 'tui', items }),
    auditLocaleFit({ locale: 'he', items })],
});

/** Defines `value` at `key` of `target` as data; the descriptor has no prototype. */
function plant(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  Object.defineProperty(target, key, /** @type {PropertyDescriptor} */ (entry));
}

/** Runs `read` with each of `fields` planted on Object.prototype, and always takes them away again. */
function planted(fields, read) {
  const keys = Object.keys(fields);
  for (const key of keys) plant(Object.prototype, key, fields[key]);
  try {
    return read();
  } finally {
    for (const key of keys) delete (/** @type {Record<string, unknown>} */ (Object.prototype))[key];
  }
}

/** A record whose `key` is an enumerable getter, counting its runs. */
function withGetter(record, key, value, runs) {
  const entry = { __proto__: null, get: () => (runs.count++, value), enumerable: true };
  return Object.defineProperty(record, key, /** @type {PropertyDescriptor} */ (entry));
}

test('fields planted on Object.prototype never stand in for options, inputs or fit items', () => {
  const want = answers();
  const got = planted({ surface: 'tui', pseudo: true, localized: true, lines: 9, mirrored: true, locale: 'ar',
    items: [], profileLanguage: 'ar', region: 'XB' }, answers);
  assert.deepEqual(got, want);
  assert.equal(planted({ pseudo: true }, () => resolveLocaleHints('en').pseudo), false, 'a planted pseudo');
  assert.equal(planted({ surface: 'tui' }, () => resolveLocaleHints('en', {}).surface), 'web', 'a planted surface');
  assert.equal(planted({ profileLanguage: 'ar' }, () => resolveLocaleHints('und').direction), 'ltr',
    'a malformed tag takes no language from the prototype');
  assert.equal(planted({ lines: 9 }, () => auditLocaleFit({ locale: 'de', items: [items[0]] }).ok), false,
    'a planted line budget');
  for (const key of ['surface', 'pseudo', 'localized', 'lines', 'profileLanguage']) {
    assert.equal(Object.hasOwn(Object.prototype, key), false, key);
  }
});

test('a getter never runs: an accessor option counts as unset and an accessor item field as missing', () => {
  const runs = { count: 0 };
  assert.equal(resolveLocaleHints('en', withGetter({}, 'pseudo', true, runs)).pseudo, false);
  assert.equal(estimateExpansion('Entry plan', 'en', withGetter({}, 'surface', 'tui', runs)).hints.surface, 'web');
  assert.throws(() => auditLocaleFit(withGetter({}, 'items', items, runs)), TypeError);
  assert.throws(() => auditLocaleFit({ items: [withGetter({ text: 'Go', columns: 2 }, 'id', 'x', runs)] }),
    { name: 'TypeError', message: 'Expected a fit item ID' });
  assert.throws(() => auditLocaleFit({ items: [withGetter({ id: 'x', columns: 2 }, 'text', 'Go', runs)] }),
    { name: 'TypeError', message: 'Expected text' });
  const listed = withGetter([items[0]], '1', items[1], runs);
  assert.throws(() => auditLocaleFit({ items: listed }), { name: 'TypeError', message: 'Expected a fit item ID' },
    'an accessor item is no fit item');
  assert.equal(runs.count, 0, 'no getter runs');
});

test('built-ins a page replaces after load change no answer', () => {
  const want = answers();
  /** @type {[object, PropertyKey][]} */
  const owned = [
    [String.prototype, 'trim'], [String.prototype, 'replace'], [String.prototype, 'split'],
    [String.prototype, 'toLowerCase'], [String.prototype, 'toUpperCase'], [String.prototype, 'slice'],
    [String.prototype, 'charCodeAt'], [String.prototype, 'matchAll'], [RegExp.prototype, 'exec'],
    [RegExp.prototype, 'test'], [RegExp.prototype, Symbol.replace], [RegExp.prototype, Symbol.split],
    [Map.prototype, 'get'], [Map.prototype, 'has'], [Set.prototype, 'has'], [Array.prototype, Symbol.iterator],
    [Array.prototype, 'map'], [Array.prototype, 'push'], [Array.prototype, 'filter'], [Array.prototype, 'join'],
    [Array.prototype, 'slice'], [Array.prototype, 'reduce'], [Array, 'from'], [Array, 'isArray'],
    [Math, 'ceil'], [Math, 'max'], [Math, 'round'], [Number, 'isSafeInteger'], [Number, 'isFinite'],
    [Intl.Segmenter.prototype, 'segment'], [Object, 'getOwnPropertyDescriptor'], [Reflect, 'apply'],
  ];
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */
  const saved = owned.map(([owner, key]) => [owner, key, /** @type {PropertyDescriptor} */ (
    Object.getOwnPropertyDescriptor(owner, key))]);
  const trap = () => { throw new Error('replaced built-in'); };
  const define = Object.defineProperty;
  let got;
  try {
    for (let i = 0; i < saved.length; i++) plant(saved[i][0], saved[i][1], trap);
    got = answers();
  } finally {
    for (let i = 0; i < saved.length; i++) define(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(got, want);
  for (const [owner, key, entry] of saved) {
    assert.equal(Object.getOwnPropertyDescriptor(owner, key)?.value, entry.value, String(key));
  }
});

test('an index setter on Array.prototype never runs and holds no finding', () => {
  const runs = { count: 0 };
  const want = auditLocaleFit({ locale: 'ar', items });
  const lines = estimateExpansion('Line one\nLine two', 'fr');
  for (let i = 0; i < 4; i++) {
    const entry = { __proto__: null, set: () => { runs.count++; }, configurable: true };
    Object.defineProperty(Array.prototype, String(i), /** @type {PropertyDescriptor} */ (entry));
  }
  try {
    assert.deepEqual(auditLocaleFit({ locale: 'ar', items }), want);
    assert.deepEqual(estimateExpansion('Line one\nLine two', 'fr'), lines);
  } finally {
    const shared = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));
    for (let i = 0; i < 4; i++) delete shared[String(i)];
  }
  assert.equal(runs.count, 0, 'no setter runs');
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
});

test('a proxy a trap makes unreadable is refused with this module’s own TypeError, never the trap’s', () => {
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const { proxy: revokedList, revoke: revokeList } = Proxy.revocable([], {});
  revokeList();
  for (const hostile of [throwing, revoked]) {
    assert.throws(() => resolveLocaleHints('en', hostile),
      { name: 'TypeError', message: 'Expected readable locale options' });
    assert.throws(() => estimateExpansion('Go', 'en', hostile), { name: 'TypeError' });
    const input = /** @type {Parameters<typeof auditLocaleFit>[0]} */ (/** @type {unknown} */ (hostile));
    assert.throws(() => auditLocaleFit(input), { name: 'TypeError', message: 'Expected readable locale fit input' });
    const item = /** @type {typeof items[0]} */ (/** @type {unknown} */ (hostile));
    assert.throws(() => auditLocaleFit({ items: [item] }), { name: 'TypeError', message: 'Expected a fit item ID' });
  }
  assert.throws(() => auditLocaleFit({ items: revokedList }),
    { name: 'TypeError', message: 'Expected an array of locale fit items' });
  const listed = new Proxy([items[0]], { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  assert.throws(() => auditLocaleFit({ items: listed }),
    { name: 'TypeError', message: 'Expected an array of locale fit items' });
});

test('a hole in the items is no fit item, as before', () => {
  assert.throws(() => auditLocaleFit({ items: [items[0], , items[1]] }),
    { name: 'TypeError', message: 'Expected a fit item ID' });
  assert.throws(() => auditLocaleFit({ locale: 'fr', surface: /** @type {'web'} */ (/** @type {unknown} */ ('pdf')),
    items: [] }), RangeError);
});
