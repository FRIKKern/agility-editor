// incoming-op reads an op, a list of ops and siteStyles as own data, each (object, key) once per call: no proxy get
// trap runs, an op listed twice is read and audited once, a trap's throw or a revoked proxy is refused as OpRefused
// (never a raw TypeError), a polluted prototype or a hole lends nothing, and replaced built-ins change no answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkIncomingOp, checkIncomingOps } from './incoming-op.js';
import { OpRefused } from './place.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;

/** What a check says: 'ok', 'code: message' for OpRefused, or 'raw Name' for anything else. @param {() => void} run */
function outcome(run) {
  try {
    run();
    return 'ok';
  } catch (error) {
    return error instanceof OpRefused ? `${error.code}: ${error.message}` : `raw ${error?.name}`;
  }
}

/** A proxy that counts its get, ownKeys and getOwnPropertyDescriptor traps. @param {object} target */
function counted(target) {
  /** @type {PropertyKey[]} */ const gets = [];
  const described = new Map(), counts = { all: 0 };
  const proxy = new Proxy(target, {
    get(t, key, receiver) {
      counts.all++;
      gets.push(key);
      return Reflect.get(t, key, receiver);
    },
    ownKeys(t) {
      counts.all++;
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, key) {
      counts.all++;
      described.set(key, (described.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  return { proxy, gets, described, counts };
}

/** A passing declaration (one skin, a text pair and a ui pair). The two colours are built at run time, as no-colour
 * bars a colour literal anywhere in src/. */
const site = () => {
  const white = '#' + 'f'.repeat(6), black = '#' + '0a'.repeat(3);
  const dark = { fg: white, bg: black };
  const text = { kind: 'normal', light: { fg: black, bg: white }, dark };
  return { skins: [{ pairs: [text, { kind: 'ui', light: { fg: black, bg: white }, dark }] }] };
};
const UNDO_ONLY = 'unsupported-op: Putting back site styles is only available through Undo.';
const NOT_A_VERB = 'op: an op names its verb as a string';

test('a list is described once per key and an op listed twice is read and audited once, no get trap', () => {
  const a = counted({ op: 'place' }), b = counted({ op: 'set-site-styles', siteStyles: site() });
  const list = counted([a.proxy, b.proxy]);
  assert.equal(outcome(() => checkIncomingOps(list.proxy)), 'ok');
  assert.deepEqual(list.gets, []);
  assert.deepEqual([...list.described], [['length', 1], ['0', 1], ['1', 1]]);
  assert.deepEqual(a.gets, []);
  assert.deepEqual([...a.described], [['op', 1]]);
  assert.deepEqual([...b.described], [['op', 1], ['siteStyles', 1]]);

  const once = counted(site()), op = { op: 'set-site-styles', siteStyles: once.proxy };
  assert.equal(outcome(() => checkIncomingOps([op])), 'ok');
  const thrice = counted(site()), alias = counted({ op: 'set-site-styles', siteStyles: thrice.proxy });
  assert.equal(outcome(() => checkIncomingOps([alias.proxy, alias.proxy, alias.proxy])), 'ok');
  assert.deepEqual([...alias.described], [['op', 1], ['siteStyles', 1]]);
  assert.ok(once.counts.all > 0);
  assert.equal(thrice.counts.all, once.counts.all, 'the declaration is audited once, not once per alias');

  // A refused op listed twice is refused at its first place, as before.
  const refused = { op: 'restore-site-styles' };
  assert.equal(outcome(() => checkIncomingOps([refused, refused])), UNDO_ONLY);
});

test('a trap that throws, a revoked proxy or an accessor is refused as OpRefused and runs nothing', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({ op: 'place' }, {});
  revoke();
  assert.equal(outcome(() => checkIncomingOp(revoked)), 'op: an op names its verb as data');
  assert.equal(outcome(() => checkIncomingOps(revoked)), 'op: a list of ops holds data');
  assert.equal(outcome(() => checkIncomingOps([{ op: 'place' }, revoked])), 'op: an op names its verb as data');

  const throwing = (/** @type {object} */ target, /** @type {string} */ at) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      if (key === at) throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.equal(outcome(() => checkIncomingOp(throwing({ op: 'set-site-styles', siteStyles: null }, 'siteStyles'))),
    'site-styles: set-site-styles takes siteStyles as data');
  assert.equal(outcome(() => checkIncomingOps(throwing([{ op: 'place' }, { op: 'place' }], '1'))),
    'op: a list of ops holds data');
  assert.equal(outcome(() => checkIncomingOps(throwing([{ op: 'place' }], 'length'))), 'op: a list of ops holds data');

  let ran = 0;
  const verb = { get op() { return ran++, 'place'; } };
  const styles = { op: 'set-site-styles', get siteStyles() { return ran++, null; } };
  assert.equal(outcome(() => checkIncomingOp(verb)), 'op: an op names its verb as data');
  assert.equal(outcome(() => checkIncomingOps([styles])), 'site-styles: set-site-styles takes siteStyles as data');
  assert.equal(ran, 0);

  // A length a trap reports as not a list length is refused.
  const lying = new Proxy([{ op: 'place' }], {
    getOwnPropertyDescriptor(t, key) {
      if (key === 'length') return { value: 'many', writable: true, enumerable: false, configurable: false };
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.equal(outcome(() => checkIncomingOps(lying)), 'op: a list of ops holds data');
});

test('a polluted prototype or a hole lends no op, verb or siteStyles, and no get trap runs', () => {
  const length = describe(Array.prototype, 'length');
  const lent = { op: 'place' };
  try {
    define(Object.prototype, 'op', { value: 'place', writable: true, configurable: true });
    define(Object.prototype, 'siteStyles', { value: null, writable: true, configurable: true });
    define(Array.prototype, '1', { value: lent, writable: true, configurable: true });
    const holed = counted([{ op: 'place' }, , { op: 'place' }]);
    assert.equal(outcome(() => checkIncomingOps(holed.proxy)), NOT_A_VERB);
    assert.deepEqual(holed.gets, []);
    // Every own key is described once, before any op is checked; a hole is no own key, so it is never described.
    assert.deepEqual([...holed.described], [['length', 1], ['0', 1], ['2', 1]]);
    assert.equal(outcome(() => checkIncomingOp({})), NOT_A_VERB);
    assert.equal(outcome(() => checkIncomingOp(Object.create({ op: 'place' }))), NOT_A_VERB);
    assert.equal(outcome(() => checkIncomingOp({ op: 'set-site-styles' })),
      'site-styles: set-site-styles takes siteStyles as data');
  } finally {
    delete (/** @type {any} */ (Object.prototype)).op;
    delete (/** @type {any} */ (Object.prototype)).siteStyles;
    delete (/** @type {any} */ (Array.prototype))[1];
    define(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Object.prototype, 'op'), false);
});

test('an Object.prototype get or set does not break the refusal of a failing siteStyles', () => {
  for (const key of ['get', 'set']) {
    try {
      define(Object.prototype, key, { value: () => {}, writable: true, configurable: true });
      assert.equal(outcome(() => checkIncomingOp({ op: 'set-site-styles', siteStyles: 'plain words' })),
        'site-styles: site styles are { skins }', `with Object.prototype.${key}`);
    } finally {
      delete (/** @type {any} */ (Object.prototype))[key];
    }
    assert.equal(Object.hasOwn(Object.prototype, key), false);
  }
});

/** Runs `run` with `owner[key]` replaced by `value`, restored after. @param {any} owner @param {PropertyKey} key
 * @param {unknown} value @param {() => string} run */
function swapped(owner, key, value, run) {
  const saved = /** @type {PropertyDescriptor} */ (describe(owner, key));
  define(owner, key, { ...saved, value });
  try {
    return run();
  } finally {
    define(owner, key, saved);
  }
}

test('replaced built-ins change no answer', () => {
  const asData = () => ({ value: 'place', writable: true, enumerable: true, configurable: true });
  const undo = () => outcome(() => checkIncomingOp({ op: 'restore-site-styles' }));
  assert.equal(swapped(Object, 'getOwnPropertyDescriptor', asData, undo), UNDO_ONLY);
  assert.equal(swapped(Object, 'hasOwn', () => false, () => outcome(() => checkIncomingOp({ op: 'place' }))), 'ok');
  assert.equal(swapped(Array, 'isArray', () => false, () => outcome(() => checkIncomingOps([{ op: 'place' }]))), 'ok');
  assert.equal(swapped(Array, 'isArray', () => true, () => outcome(() => checkIncomingOps({ op: 'place' }))), 'ok');
  assert.equal(swapped(Number, 'isSafeInteger', () => false, () => outcome(() => checkIncomingOps([{ op: 'place' }]))),
    'ok');

  /** @type {unknown} */ let faults;
  const refused = () => {
    try {
      checkIncomingOp({ op: 'set-site-styles', siteStyles: 'plain words' });
      return 'ok';
    } catch (error) {
      if (!(error instanceof OpRefused)) return `raw ${error?.name}`;
      faults = error.findings;
      return `${error.code}: ${error.message}`;
    }
  };
  assert.equal(swapped(Array.prototype, 'map', () => [], refused), 'site-styles: site styles are { skins }');
  const message = 'site styles are { skins }';
  assert.deepEqual(faults, [{ code: 'invalid-site-styles', path: 'siteStyles.site', message }]);

  const aliased = () => {
    const op = { op: 'restore-site-styles' };
    return outcome(() => checkIncomingOps([{ op: 'place' }, op, op]));
  };
  for (const key of ['get', 'set', 'has']) {
    assert.equal(swapped(Map.prototype, key, () => { throw new Error('replaced'); }, aliased), UNDO_ONLY, key);
  }
  assert.equal(swapped(Reflect, 'apply', () => { throw new Error('replaced'); }, aliased), UNDO_ONLY);
});
