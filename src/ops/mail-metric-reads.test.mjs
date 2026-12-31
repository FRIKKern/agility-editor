import assert from 'node:assert/strict';
import test from 'node:test';
import * as metric from './mail-metric.js';

/** Send runtime input through the boundary even when it fails the declared types. */
const { calloutFits, FIGURE, METRIC_CELL } = /** @type {any} */ (metric);

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too, last.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target @param {unknown} [value] */
const throwing = (target, value = new Error('trap')) => new Proxy(target, {
  get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
  getPrototypeOf() { throw value; }, has() { throw value; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

// A metric's note as the callout pattern matches it: its words, then the title in them.
const metricNote = () => [`<p${FIGURE}><strong>48%`, '48%'];
const plainNote = () => ['<p><strong>Harbour notes', 'Harbour notes'];

test('calloutFits still reads a matched note as before', () => {
  assert.equal(calloutFits(metricNote(), METRIC_CELL), true, 'a figure in a metric cell');
  assert.equal(calloutFits(plainNote(), ''), true, 'a plain title in a plain cell');
  assert.equal(calloutFits(metricNote(), ''), false, 'a figure in a plain cell');
  assert.equal(calloutFits(plainNote(), METRIC_CELL), false, 'a plain title in a metric cell');
  assert.equal(calloutFits(['<p>', undefined], METRIC_CELL), true, 'no title');
  assert.equal(calloutFits(['<p><strong>&nbsp;', '&nbsp;'], ''), false, 'a title with no visible words');
  const exec = new RegExp(`(?:${metric.TITLE}([^<]*)</strong>)?`).exec(`<p${FIGURE}><strong>48%</strong>`);
  assert.equal(calloutFits(exec, METRIC_CELL), true, 'a real match');
});

test('calloutFits uses no list iterator, startsWith or test replaced after load', () => {
  let ran = 0;
  polluted(Array.prototype, Symbol.iterator, function* planted() { ran += 1; yield '<p>'; }, () => {
    assert.equal(calloutFits(metricNote(), METRIC_CELL), true, 'a figure in a metric cell');
  });
  polluted(String.prototype, 'startsWith', () => { ran += 1; return false; }, () => {
    assert.equal(calloutFits(metricNote(), METRIC_CELL), true, 'a figure is still a figure');
  });
  polluted(RegExp.prototype, 'test', () => { ran += 1; return false; }, () => {
    assert.equal(calloutFits(plainNote(), ''), true, 'visible words are still visible');
  });
  polluted(RegExp.prototype, 'exec', () => { ran += 1; return null; }, () => {
    assert.equal(calloutFits(['<p><strong>&nbsp;', '&nbsp;'], ''), false, 'no visible words appear');
  });
  assert.equal(ran, 0, 'no replaced built-in ran');
});

test('calloutFits takes no title or words from a prototype', () => {
  const holed = ['<p><strong>', ,];
  polluted(Array.prototype, 1, ' ', () => assert.equal(calloutFits(holed, ''), true, 'a hole is no title'));
  polluted(Object.prototype, 1, ' ', () => assert.equal(calloutFits(holed, ''), true, 'nor from Object'));
  const wordless = [, 'Harbour notes'];
  polluted(Array.prototype, 0, '<p><strong>', () => {
    assert.equal(calloutFits(wordless, ''), false, 'inherited words are no words');
  });
});

test('calloutFits runs no getter and no words of another type', () => {
  let ran = 0;
  const getter = ['<p><strong>'];
  Object.defineProperty(getter, 1, { get() { ran += 1; return 'Harbour notes'; } });
  assert.equal(calloutFits(getter, ''), false, 'a title behind a getter');
  const words = { startsWith() { ran += 1; return false; } };
  assert.equal(calloutFits([words, 'Harbour notes'], ''), false, 'words that are not a string');
  assert.equal(calloutFits(['<p>', 48], ''), false, 'a title that is not a string');
  assert.equal(ran, 0, 'no getter or own method ran');
});

test('calloutFits refuses hostile proxies and non-lists as data', () => {
  assert.equal(calloutFits(throwing(metricNote()), METRIC_CELL), false, 'a throwing proxy');
  assert.equal(calloutFits(throwing(metricNote(), 'not an error'), METRIC_CELL), false, 'a thrown non-error');
  assert.equal(calloutFits(revoked(), METRIC_CELL), false, 'a revoked proxy');
  for (const note of [null, undefined, 'note', 48, { 0: '<p>', 1: 'Harbour notes' }]) {
    assert.equal(calloutFits(note, ''), false, `${typeof note} is no note`);
  }
  /** @type {string[]} */ const traps = [];
  const watched = new Proxy(metricNote(), {
    get(target, key, receiver) { traps.push('get'); return Reflect.get(target, key, receiver); },
  });
  assert.equal(calloutFits(watched, METRIC_CELL), true, 'a proxy over own data reads as that data');
  assert.deepEqual(traps, [], 'no get trap ran');
});
