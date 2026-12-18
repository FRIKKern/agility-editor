// site-styles reads a declaration and a section as own data, each prototype, key list, length and property once per
// call, with built-ins taken at load: no get trap or accessor runs, a polluted Object.prototype or Array.prototype
// supplies nothing and its setters never run, a list whose own keys disagree with its length is refused, a trap that
// throws is one finding (never a throw), and replaced built-ins change nothing. Every plant is put back in a finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditSiteStyles, contrastRatio, declaresSiteStyles, siteStylesFindings, siteStylesSnapshot, withSiteStyles,
} from './site-styles.js';

const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const ARRAY_LENGTH = Array.prototype.length;
/** Colours are built, so no colour value sits in src/. @param {string} digits */
const hex = (digits) => '#' + digits;
const DEEP = hex('0a0a0a'), LIGHT = hex('ffffff'), GREY = hex('949494');
const text = () => ({ kind: 'normal', light: { fg: DEEP, bg: LIGHT }, dark: { fg: LIGHT, bg: DEEP } });
const control = () => ({ kind: 'ui', light: { fg: GREY, bg: LIGHT }, dark: { fg: LIGHT, bg: DEEP } });
const passing = () => ({ skins: [{ pairs: [text(), control()] }] });
const UNREADABLE = { code: 'invalid-site-styles', path: 'site',
  message: 'site styles are plain JSON data (cannot be read as JSON data)' };
const NOT_JSON = 'site styles are plain JSON data (site.skins: expected a dense list)';

/** @param {object} fields @returns {PropertyDescriptor} */
const slot = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `read` with each [target, key, descriptor] planted, then puts every one back whatever happens.
 * @template T @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => T} read @returns {T} */
function planted(plants, read) {
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = describe(plants[i][0], plants[i][1]);
  try {
    for (let i = 0; i < plants.length; i++) {
      define(plants[i][0], plants[i][1], slot({ configurable: true, ...plants[i][2] }));
    }
    return read();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      remove(plants[i][0], plants[i][1]);
      const had = saved[i];
      if (had) define(plants[i][0], plants[i][1], slot(had));
    }
    define(Array.prototype, 'length', slot({ value: ARRAY_LENGTH }));
  }
}

/** Wraps every object in the value in a proxy that counts each trap per object and key. @param {unknown} value
 * @param {Map<string, number>} reads @param {string} [at] @returns {unknown} */
function counted(value, reads, at = 'site') {
  if (value === null || typeof value !== 'object') return value;
  const target = Array.isArray(value) ? [] : {};
  for (const key of Reflect.ownKeys(value)) {
    const entry = /** @type {PropertyDescriptor} */ (describe(value, key));
    if (key !== 'length') define(target, key, { ...entry, value: counted(entry.value, reads, `${at}.${String(key)}`) });
  }
  if (Array.isArray(value)) define(target, 'length', slot({ value: value.length, writable: true }));
  const note = (/** @type {string} */ name) => reads.set(name, (reads.get(name) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { note(`${at} get ${String(key)}`); return Reflect.get(t, key, r); },
    has(t, key) { note(`${at} has ${String(key)}`); return Reflect.has(t, key); },
    ownKeys(t) { note(`${at} ownKeys`); return Reflect.ownKeys(t); },
    getPrototypeOf(t) { note(`${at} getPrototypeOf`); return Reflect.getPrototypeOf(t); },
    getOwnPropertyDescriptor(t, key) { note(`${at} describe ${String(key)}`); return describe(t, key); },
  });
}

test('each prototype, key list, length and property is read once per call, and no get trap runs', () => {
  const reads = new Map();
  const audit = auditSiteStyles(counted(passing(), reads));
  assert.deepEqual(audit, { ok: true, findings: [], pairs: 4, passed: 4, data: passing() });
  const twice = [...reads].filter(([, n]) => n !== 1), gets = [...reads].filter(([name]) => / (get|has) /.test(name));
  assert.deepEqual(twice, []);
  assert.deepEqual(gets, []);
  assert.equal(reads.get('site describe skins'), 1);
  assert.equal(reads.get('site.skins describe length'), 1);
  const section = new Map();
  assert.deepEqual(siteStylesFindings(counted({ siteStyles: passing() }, section)), []);
  assert.deepEqual([...section].filter(([name, n]) => n !== 1 || / (get|has) /.test(name)), []);
});

test('a list whose own indices disagree with its length is refused, at skins and at pairs', () => {
  let gets = 0;
  /** @param {unknown} item */
  const lying = (item) => new Proxy([], {
    get: (t, key) => (gets++, Reflect.get(t, key)),
    ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (t, key) => key === '0'
      ? slot({ value: item, enumerable: true, writable: true, configurable: true }) : describe(t, key),
  });
  assert.deepEqual(auditSiteStyles({ skins: lying({ pairs: [text()] }) }).findings,
    [{ code: 'invalid-site-styles', path: 'site', message: NOT_JSON }]);
  assert.match(auditSiteStyles({ skins: [{ pairs: lying(text()) }] }).findings[0].message,
    /site\.skins\.0\.pairs: expected a dense list/);
  assert.equal(gets, 0, 'the length is read by its descriptor, never through get');
});

test('a polluted Object.prototype or Array.prototype supplies nothing, and its setters never run', () => {
  let ran = 0;
  const trip = slot({ get() { ran++; return text().dark; }, set() { ran++; } });
  const half = { skins: [{ pairs: [{ kind: 'ring', light: { fg: DEEP, bg: LIGHT } }] }] };
  const plants = /** @type {[object, PropertyKey, PropertyDescriptor][]} */ ([
    [Object.prototype, 'dark', trip], [Object.prototype, 'min', trip], [Object.prototype, 'skins', trip],
    [Object.prototype, 'pairs', trip], [Object.prototype, 'site_styles', trip], [Object.prototype, 'ratio', trip],
    [Array.prototype, '0', trip], [Array.prototype, '1', trip], [Array.prototype, '2', trip],
  ]);
  const result = planted(plants, () => ({
    half: auditSiteStyles(half), none: auditSiteStyles({}), section: siteStylesFindings({ siteStyles: half }),
    snapshot: withSiteStyles({ laws: 1 }, { siteStyles: passing() }), declares: declaresSiteStyles({}),
  }));
  assert.equal(ran, 0);
  assert.deepEqual(result.half.findings.map(({ code, path }) => [code, path]),
    [['ungradable', 'skins[0].pairs[0].dark']]);
  assert.equal(Object.hasOwn(result.half.findings, '0'), true);
  assert.deepEqual(result.none.findings.map(({ code }) => code), ['invalid-list']);
  assert.deepEqual(result.section.map(({ path }) => path), ['siteStyles.skins[0].pairs[0].dark']);
  assert.deepEqual(result.snapshot, { laws: 1, site_styles: passing() });
  assert.equal(Object.hasOwn(result.snapshot, 'site_styles'), true);
  assert.equal(result.declares, false);
});

test('a revoked proxy or throwing trap anywhere is one finding, never a throw, and what it threw is untouched', () => {
  const revoked = () => { const { proxy, revoke } = Proxy.revocable({}, {}); revoke(); return proxy; };
  let touched = 0;
  const thrown = new Proxy({}, {
    get() { touched++; return undefined; }, getPrototypeOf() { touched++; return null; },
  });
  const throwing = new Proxy({}, {
    ownKeys() { throw thrown; }, getOwnPropertyDescriptor() { throw thrown; },
  });
  for (const bad of [revoked(), throwing]) {
    for (const value of [bad, { skins: bad }, { skins: [bad] }, { skins: [{ pairs: [bad] }] },
      { skins: [{ pairs: [{ ...text(), dark: bad }] }] }]) {
      assert.deepEqual(auditSiteStyles(value), { ok: false, pairs: 0, passed: 0, data: null, findings: [UNREADABLE] });
    }
    const unreadable = [{ ...UNREADABLE, path: 'siteStyles.site' }];
    assert.deepEqual(siteStylesFindings(bad), unreadable);
    assert.equal(declaresSiteStyles(bad), false);
    assert.deepEqual(siteStylesSnapshot(bad), { site_styles: null });
    assert.deepEqual(siteStylesFindings({ siteStyles: { skins: [bad] } }), unreadable);
    assert.deepEqual(siteStylesSnapshot({ siteStyles: { skins: [bad] } }), { site_styles: null });
  }
  assert.equal(touched, 0);
  let ran = 0;
  const accessor = Object.defineProperty({}, 'siteStyles', { enumerable: true, get() { ran++; return passing(); } });
  assert.equal(declaresSiteStyles(accessor), true);
  assert.deepEqual(siteStylesFindings(accessor), [{ ...UNREADABLE, path: 'siteStyles.site' }]);
  assert.deepEqual(siteStylesSnapshot(accessor), { site_styles: null });
  assert.equal(ran, 0);
});

test('replaced built-ins change nothing read and are never called', () => {
  const seen = { calls: 0 };
  /** @param {object} target @param {PropertyKey} key @returns {[object, PropertyKey, PropertyDescriptor]} */
  const spy = (target, key) => [target, key, slot({ writable: true, value: function () {
    seen.calls++;
    throw new Error(`${String(key)} was called`);
  } })];
  const failing = { skins: [{ pairs: [text(), { ...control(), light: { fg: hex('959595'), bg: LIGHT } }] }] };
  const before = { audit: auditSiteStyles(failing), ratio: contrastRatio(GREY, LIGHT),
    findings: siteStylesFindings({ siteStyles: failing }), snapshot: siteStylesSnapshot({ siteStyles: failing }) };
  const after = planted([
    spy(Array, 'isArray'), spy(Array.prototype, 'push'), spy(Array.prototype, 'map'), spy(Array.prototype, 'forEach'),
    spy(Array.prototype, 'sort'), spy(Array.prototype, 'some'), spy(Object, 'getOwnPropertyDescriptor'),
    spy(Object, 'getPrototypeOf'), spy(Object, 'hasOwn'), spy(Object, 'fromEntries'), spy(Reflect, 'ownKeys'),
    spy(Reflect, 'apply'), spy(Reflect, 'defineProperty'), spy(Reflect, 'getOwnPropertyDescriptor'),
    spy(RegExp.prototype, 'exec'), spy(String.prototype, 'replace'), spy(String.prototype, 'charCodeAt'),
    spy(Number, 'isFinite'), spy(Number, 'isSafeInteger'), spy(Math, 'max'), spy(Math, 'min'), spy(Math, 'floor'),
    spy(globalThis, 'parseInt'), spy(globalThis, 'structuredClone'), spy(Set.prototype, 'has'),
  ], () => ({ audit: auditSiteStyles(failing), ratio: contrastRatio(GREY, LIGHT),
    findings: siteStylesFindings({ siteStyles: failing }), snapshot: siteStylesSnapshot({ siteStyles: failing }) }));
  assert.equal(seen.calls, 0);
  assert.deepEqual(after, before);
  assert.equal(before.audit.findings.length, 1);
  assert.deepEqual(before.snapshot, { site_styles: failing });
});
