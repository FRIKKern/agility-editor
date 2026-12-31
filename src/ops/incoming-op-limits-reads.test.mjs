// incoming-op's one reader per call: a function is never read, every own key (string or symbol, enumerable or not)
// is described once, an accessor among an op's own keys is refused, a failed read is asked once, a list's keys are
// checked against its length before any item is described, and a call past its budget is refused as OpRefused with
// nothing leaking into the next call.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkIncomingOp, checkIncomingOps } from './incoming-op.js';
import { MAX_DEPTH, MAX_VISITS, opReader } from './incoming-op-read.js';
import { OpRefused } from './place.js';

/** @param {() => void} run */
function outcome(run) {
  try {
    run();
    return 'ok';
  } catch (error) {
    return error instanceof OpRefused ? `${error.code}: ${error.message}` : `raw ${error?.name}`;
  }
}
const NOT_A_VERB = 'op: an op names its verb as a string', AS_DATA = 'op: an op names its verb as data';
const LIST = 'op: a list of ops holds data', FIELDS = 'op: an op holds its fields as data';

/** A proxy whose every trap is counted. @param {object} target @param {ProxyHandler<object>} [extra] */
function traced(target, extra = {}) {
  /** @type {string[]} */ const traps = [];
  /** @type {ProxyHandler<object>} */ const handler = {};
  for (const name of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'apply']) {
    const own = /** @type {Record<string, Function>} */ (/** @type {unknown} */ (extra))[name];
    /** @type {Record<string, Function>} */ (/** @type {unknown} */ (handler))[name] = (...args) => {
      traps.push(name);
      return own ? own(...args) : /** @type {Function} */ (Reflect[/** @type {'get'} */ (name)])(...args);
    };
  }
  return { proxy: new Proxy(target, handler), traps };
}

test('a function, a callable proxy included, names no verb and none of its traps runs', () => {
  const fn = traced(() => {});
  assert.equal(outcome(() => checkIncomingOp(fn.proxy)), NOT_A_VERB);
  assert.equal(outcome(() => checkIncomingOps(fn.proxy)), NOT_A_VERB);
  assert.equal(outcome(() => checkIncomingOps([{ op: 'place' }, fn.proxy])), NOT_A_VERB);
  assert.deepEqual(fn.traps, []);
});

test('every own key is described once, symbols and hidden keys too; an accessor among them is refused', () => {
  const tag = Symbol('tag'), op = { op: 'place', [tag]: 1 };
  Object.defineProperty(op, 'hidden', { value: 2, enumerable: false });
  const seen = traced(op);
  assert.equal(outcome(() => checkIncomingOps([seen.proxy, seen.proxy])), 'ok');
  assert.deepEqual(seen.traps, ['ownKeys', 'getOwnPropertyDescriptor', 'getOwnPropertyDescriptor',
    'getOwnPropertyDescriptor']);

  // A hidden verb is read as before.
  const hidden = Object.defineProperty({}, 'op', { value: 'place', enumerable: false });
  assert.equal(outcome(() => checkIncomingOp(hidden)), 'ok');

  let ran = 0;
  const getter = { get() { return ran++, 1; }, enumerable: true, configurable: true };
  assert.equal(outcome(() => checkIncomingOp(Object.defineProperty({ op: 'place' }, 'x', getter))), FIELDS);
  assert.equal(outcome(() => checkIncomingOp(Object.defineProperty({ op: 'place' }, tag, getter))), FIELDS);
  assert.equal(outcome(() => checkIncomingOp(Object.defineProperty({ op: 'place' }, 'siteStyles', getter))), FIELDS);
  assert.equal(outcome(() => checkIncomingOps([Object.defineProperty({ op: 'place' }, 'x', getter)])), FIELDS);
  // The verb's own refusals still come first, as before.
  assert.equal(outcome(() => checkIncomingOp(Object.defineProperty({}, 'x', getter))), NOT_A_VERB);
  assert.equal(ran, 0);

  // A list's extra data key is ignored as before; an accessor that is no index is refused.
  const labelled = Object.assign([{ op: 'place' }], { label: 'x' });
  assert.equal(outcome(() => checkIncomingOps(labelled)), 'ok');
  assert.equal(outcome(() => checkIncomingOps(Object.defineProperty([{ op: 'place' }], 'x', getter))), LIST);
  assert.equal(outcome(() => checkIncomingOps(Object.defineProperty([{ op: 'place' }], tag, getter))), LIST);
  assert.equal(ran, 0);
});

test('a failed read is remembered for the call and asked once; the next call asks again', () => {
  let asked = 0;
  const broken = new Proxy({ op: 'place' }, { ownKeys() { asked++; throw new Error('keys'); } });
  assert.equal(outcome(() => checkIncomingOps([{ op: 'place' }, broken, broken])), AS_DATA);
  assert.equal(asked, 1);
  assert.equal(outcome(() => checkIncomingOp(broken)), AS_DATA);
  assert.equal(asked, 2, 'no memo outlives its call');

  const list = new Proxy([{ op: 'place' }], { ownKeys() { throw new Error('keys'); } });
  assert.equal(outcome(() => checkIncomingOps(list)), LIST);
});

test("a list's keys are checked against its length before any item is described", () => {
  const item = traced({ op: 'place' });
  /** @type {PropertyKey[]} */ const described = [];
  const lying = new Proxy([item.proxy], {
    ownKeys: () => ['0', '1', 'length'],
    getOwnPropertyDescriptor(t, key) {
      described.push(key);
      if (key === '1') return { value: { op: 'place' }, writable: true, enumerable: true, configurable: true };
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.equal(outcome(() => checkIncomingOps(lying)), LIST);
  assert.deepEqual(described, ['length']);
  assert.deepEqual(item.traps, []);
});

test('a call past its budget is refused as OpRefused, and the next call starts fresh', () => {
  const op = { op: 'place' }, many = new Array(MAX_VISITS).fill(op);
  assert.equal(outcome(() => checkIncomingOps(many)), 'op: a list of ops is too big to read');
  assert.equal(outcome(() => checkIncomingOps([op, op])), 'ok');
  assert.equal(outcome(() => checkIncomingOps(new Array(1000).fill(op))), 'ok');
});

test('a memoized list charges its length at one more level on every visit, as a fresh one does', () => {
  const fresh = opReader(), list = [{ op: 'place' }];
  assert.throws(() => fresh.entry(list, MAX_DEPTH), (error) => error === fresh.stop);
  const cached = opReader();
  cached.entry(list, 0);
  assert.throws(() => cached.entry(list, MAX_DEPTH), (error) => error === cached.stop);
});

test('every visit of a shared list or a shared set-site-styles op is charged in full', () => {
  // Each reference costs 5 steps (a visit, two own keys and the length or the siteStyles slot) plus 1 in the outer
  // list: 5 * 209,715 + 3 is past 2^20.
  const TOO_BIG = 'op: a list of ops is too big to read', count = 209715;
  assert.equal(outcome(() => checkIncomingOps(new Array(count).fill(Object.assign([], { op: 'place' })))), TOO_BIG);
  const styles = { op: 'set-site-styles', siteStyles: null };
  assert.equal(outcome(() => checkIncomingOps(new Array(count).fill(styles))), TOO_BIG);
  assert.equal(outcome(() => checkIncomingOps(new Array(1000).fill(styles))), 'ok');
});

test('plain ops answer as before', () => {
  assert.equal(outcome(() => checkIncomingOps([])), 'ok');
  assert.equal(outcome(() => checkIncomingOps({ op: 'place', block: { id: 'a', text: 'Hi' } })), 'ok');
  assert.equal(outcome(() => checkIncomingOps([{ op: 'place' }, 'place'])), NOT_A_VERB);
  assert.equal(outcome(() => checkIncomingOps([{ op: 'restore-site-styles' }])),
    'unsupported-op: Putting back site styles is only available through Undo.');
  assert.equal(outcome(() => checkIncomingOp({ op: 'set-site-styles', siteStyles: null })), 'ok');
  assert.equal(outcome(() => checkIncomingOp({ op: 'set-site-styles' })),
    'site-styles: set-site-styles takes siteStyles as data');
  try {
    checkIncomingOp({ op: 'set-site-styles', siteStyles: 'plain words' });
    assert.fail('refused');
  } catch (error) {
    assert.ok(error instanceof OpRefused);
    assert.deepEqual(error.findings,
      [{ code: 'invalid-site-styles', path: 'siteStyles.site', message: 'site styles are { skins }' }]);
  }
});
