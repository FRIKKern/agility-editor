import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { auditMailContrast, planMailDarkMode } from './mail-darkmode.js';

const CLIENTS = ['outlook-web', 'outlook-mso', 'gmail-ios', 'gmail-android'];
/** @param {number} [ink] @param {number} [surface] */
const sample = (ink = 0, surface = 1) => ({ foregroundLuminance: ink, surfaceLuminance: surface });
/** @param {string} [id] @param {string} [kind] @returns {Record<string, unknown>} */
const block = (id = 'copy', kind = 'text') => ({
  id, kind,
  light: { foreground: '--bark-ink-primary', surface: '--ui-surface-canvas', ...sample(0.4, 0) },
  dark: { foreground: '--bark-ink-night', surface: '--ui-surface-night', ...sample(1, 0) },
  inverted: Object.fromEntries(CLIENTS.map((client) => [client, sample(1, 0)])),
});
/** @param {unknown[]} blocks */
const spec = (...blocks) => ({ surface: 'email', blocks });
/** @param {{ findings: readonly { code: string, path: string }[] }} result */
const codes = (result) => result.findings.map(({ code, path }) => [code, path]);
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

/** A proxy over `target` that counts each trap by kind and key, and fails any `get`.
 * @param {object} target @param {Record<string, number>} counts @param {string} name */
function counted(target, counts, name) {
  /** @param {string} key */
  const tick = (key) => { counts[`${name}:${key}`] = (counts[`${name}:${key}`] ?? 0) + 1; };
  return new Proxy(target, {
    get(t, key) { tick(`get ${String(key)}`); return Reflect.get(t, key); },
    getPrototypeOf(t) { tick('proto'); return Reflect.getPrototypeOf(t); },
    ownKeys(t) { tick('keys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) { tick(`own ${String(key)}`); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, remove = Reflect.deleteProperty;
const describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;

/** Runs `body` with `keys` defined on `owner`, then puts back what they replaced and Array.prototype's length, by
 * built-ins taken at load, so a replaced one or a planted index cannot stop the restore.
 * @param {object} owner @param {Record<PropertyKey, unknown>} keys @param {() => unknown} body */
function planted(owner, keys, body) {
  const names = ownKeys(keys), before = new SavedMap();
  for (let i = 0; i < names.length; i += 1) apply(mapSet, before, [i, describe(owner, names[i])]);
  try {
    for (let i = 0; i < names.length; i += 1) {
      define(owner, names[i], { ...describe(keys, names[i]), enumerable: false, configurable: true });
    }
    return body();
  } finally {
    for (let i = names.length - 1; i >= 0; i -= 1) {
      remove(owner, names[i]);
      const was = apply(mapGet, before, [i]);
      if (was) define(owner, names[i], was);
    }
    Array.prototype.length = 0;
  }
}

test('each object is read once per call, as own data, even when it is passed twice', () => {
  for (const run of [planMailDarkMode, auditMailContrast]) {
    /** @type {Record<string, number>} */ const counts = {};
    const base = block();
    const pair = counted({ foreground: '--bark-ink-night', surface: '--ui-surface-night', ...sample(1, 0) },
      counts, 'pair');
    const inverted = counted(/** @type {object} */ (base.inverted), counts, 'inverted');
    const one = counted({ ...base, light: pair, dark: pair, inverted }, counts, 'block');
    const blocks = counted([one, one], counts, 'blocks');
    const result = run(counted({ surface: 'email', blocks }, counts, 'spec'));
    deepEqual(codes(result), [['mail-darkmode-spec', 'blocks[1].id']]);
    for (const [key, count] of Object.entries(counts)) {
      ok(!key.includes(':get '), `${run.name} ran get for ${key}`);
      equal(count, 1, `${run.name} read ${key} ${count} times`);
    }
    for (const key of ['spec:keys', 'blocks:keys', 'block:keys', 'pair:keys', 'pair:own surfaceLuminance']) {
      equal(counts[key], 1, `${run.name} never read ${key}`);
    }
    equal(counts['inverted:keys'], 1);
  }
});

test('a page that replaces built-ins after load changes no plan or audit', () => {
  const input = spec(block('a"é', 'cta'), block('b'), block('b'));
  const dim = { ...(/** @type {object} */ (block().light)), ...sample(0.1, 0.1) };
  const good = spec(block('a"é', 'cta'), { ...block('dim'), light: dim });
  const before = [planMailDarkMode(input), planMailDarkMode(good), auditMailContrast(good)];
  const broken = () => { throw new Error('replaced'); };
  /** @type {unknown[]} */ let after = [];
  const swap = (/** @type {object} */ owner, /** @type {Record<PropertyKey, unknown>} */ keys,
    /** @type {() => unknown} */ body) => () => planted(owner, keys, body);
  const run = swap(Array.prototype, { push: broken, map: broken, flatMap: broken, join: broken,
    [Symbol.iterator]: broken }, swap(String.prototype, { replace: broken, trim: broken, includes: broken,
    indexOf: broken, codePointAt: broken, slice: broken }, swap(RegExp.prototype, { test: broken, exec: broken },
    swap(Map.prototype, { get: broken }, swap(Set.prototype, { has: broken, add: broken },
      swap(Object, { freeze: (/** @type {unknown} */ v) => v, entries: broken, getOwnPropertyDescriptor: broken,
        getPrototypeOf: broken, hasOwn: broken }, swap(Math, { max: broken, min: broken },
        swap(Number.prototype, { toString: broken }, swap(Reflect, { apply: broken, ownKeys: broken },
          swap(WeakMap.prototype, { get: broken, set: broken, has: broken }, () => {
            after = [planMailDarkMode(input), planMailDarkMode(good), auditMailContrast(good)];
          }))))))))));
  run();
  deepEqual(after, before);
  ok(Object.isFrozen(/** @type {{ plan: object }} */ (/** @type {unknown} */ (after[1])).plan));
  equal(Array.prototype.length, 0);
});

test('a planted Array.prototype index or Object.prototype key adds, hides or supplies nothing', () => {
  const missing = { ...block(), light: { foreground: '--bark-ink-primary', surface: '--ui-surface-canvas' } };
  const image = block('b', 'image');
  delete image.inverted;
  const input = spec(missing, image);
  const expected = codes(auditMailContrast(input));
  let calls = 0;
  const trap = { get() { calls++; return 'planted'; }, set() { calls++; } };
  const keys = Object.fromEntries(['0', '1', '2', '3', '4'].map((key) => [key, undefined]));
  /** @type {unknown} */ let result;
  planted(Array.prototype, {}, () => {
    for (const key of Object.keys(keys)) Object.defineProperty(Array.prototype, key, { ...trap, configurable: true });
    try {
      planted(Object.prototype, { foregroundLuminance: 0, surfaceLuminance: 1, inverted: {}, id: 'x',
        'outlook-web': sample(), text: 9 }, () => { result = auditMailContrast(input); });
    } finally {
      for (const key of Object.keys(keys)) Reflect.deleteProperty(Array.prototype, key);
    }
  });
  equal(Array.prototype.length, 0);
  equal(calls, 0);
  deepEqual(codes(/** @type {{ findings: { code: string, path: string }[] }} */ (result)), expected);
  equal(expected[0][1], 'blocks[0].light');
});

test('a lying length, a hole or an extra key on the block list is refused without walking it', () => {
  const lying = new Proxy([], {
    ownKeys: () => ['length'],
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value: 0xffffffff, writable: true, enumerable: false, configurable: false } : undefined,
  });
  const extra = Object.assign([block()], { note: 'x' }), symbol = [block()];
  Object.defineProperty(symbol, Symbol('extra'), { value: 1, enumerable: true });
  const unlisted = new Proxy([block()], { ownKeys: (t) => [...Reflect.ownKeys(t), 'ghost'] });
  for (const blocks of [lying, Array(0xffffffff), [block(), , block('b')], extra, symbol, unlisted]) {
    const started = performance.now();
    deepEqual(codes(planMailDarkMode({ blocks })), [['mail-darkmode-spec', 'blocks']]);
    ok(performance.now() - started < 1000);
  }
});

test('a throwing or revoked proxy at any layer is a finding, not a throw', () => {
  for (const bad of [hostile(), revoked()]) {
    deepEqual(codes(planMailDarkMode(bad)), [['mail-darkmode-spec', 'spec']]);
    deepEqual(codes(planMailDarkMode({ blocks: bad })), [['mail-darkmode-spec', 'blocks']]);
    deepEqual(codes(planMailDarkMode(spec(bad))), [['mail-darkmode-spec', 'blocks[0]']]);
    deepEqual(codes(planMailDarkMode(spec({ ...block(), light: bad }))), [['mail-darkmode-spec', 'blocks[0].light']]);
    deepEqual(codes(auditMailContrast(spec({ ...block(), inverted: bad }))),
      [['mail-darkmode-spec', 'blocks[0].inverted']]);
    const samples = /** @type {Record<string, unknown>} */ (block().inverted);
    samples['gmail-ios'] = bad;
    deepEqual(codes(auditMailContrast(spec({ ...block(), inverted: samples }))),
      [['mail-inversion-sample', 'blocks[0].inverted.gmail-ios']]);
  }
});

test('a null-prototype id record and a "__proto__" id are plain data', () => {
  const result = planMailDarkMode(spec(block('__proto__'), block('constructor'), block('__proto__')));
  deepEqual(codes(result), [['mail-darkmode-spec', 'blocks[2].id']]);
  deepEqual(codes(planMailDarkMode(spec({ ...block(), id: Object.create(null) }))),
    [['mail-darkmode-spec', 'blocks[0].id']]);
  deepEqual(codes(planMailDarkMode(spec({ ...block(), kind: 'toString' }))),
    [['mail-darkmode-spec', 'blocks[0].kind']]);
  equal(planMailDarkMode(spec(block('__proto__'))).plan?.blocks[0].id, '__proto__');
});
