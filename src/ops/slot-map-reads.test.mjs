// Slot mapping reads its block, doc and options as own data, once per call, on built-ins taken at load: getters,
// planted prototype keys, proxies, throwing or revoked traps, callables, lying lists and swapped built-ins change no
// result and run nothing of the caller's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from './place.js';
import { mapBlockSlots } from './slot-map.js';

/** @param {unknown} block @param {string} surface @param {unknown} [options] */
const map = (block, surface, options) => mapBlockSlots(block, /** @type {never} */ (surface),
  /** @type {never} */ (options));
/** The refusal `fn` throws, as plain data. @param {() => unknown} fn */
function refusal(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof OpRefused);
    return [error.code, error.findings[0].path, error.message];
  }
  return assert.fail('no refusal');
}

/** A hero with every slot, two bound from the doc. */
function block() {
  return { id: 'story', type: 'hero', binding: { field: 'story.title', mode: 'text' },
    intent: { boundFieldRefs: ['story.note'] },
    slots: { badge: 'New', action: { type: 'button', label: 'Visit', href: '/visit' }, caption: 'At the bend',
      body: ['Pack ', { type: 'text', text: 'lunch' }], items: [{ id: 'first', slots: { title: 'First stop' } }],
      media: { src: '/trail.png', alt: 'Trail bend', width: 400,
        sources: [{ src: '/b.png', width: 300 }, { src: '/a.png', width: 100 }] } } };
}
const doc = () => ({ story: { title: 'A day out', note: 'n' } });

test('getters on any own key, hidden or Symbol, never run and refuse as copyData did', () => {
  let ran = 0;
  const getter = (/** @type {boolean} */ enumerable) => ({ enumerable, configurable: true, get() { ran += 1; } });
  const loud = block(), hidden = block(), symbol = block(), options = { doc: doc() };
  Object.defineProperty(loud.slots, 'title', getter(true));
  Object.defineProperty(hidden.slots.media, 'poster', getter(false));
  Object.defineProperty(symbol.slots.action, Symbol('href'), getter(false));
  Object.defineProperty(options, 'cols', getter(false));
  assert.deepEqual(refusal(() => map(loud, 'web')),
    ['slot-data', 'block.slots', 'expected enumerable data properties']);
  assert.deepEqual(refusal(() => map(hidden, 'web')),
    ['slot-data', 'block.slots.media', 'expected enumerable data properties']);
  assert.deepEqual(refusal(() => map(symbol, 'web')), ['slot-data', 'block.slots.action', 'expected string keys']);
  assert.deepEqual(refusal(() => map(block(), 'web', options)),
    ['slot-data', 'options', 'expected enumerable data properties']);
  assert.equal(ran, 0);
});

test('lying, sparse and keyed lists are refused as no dense list', () => {
  const lying = new Proxy(['Pack '], { getOwnPropertyDescriptor(t, k) {
    return k === 'length' ? { value: 2, writable: true } : Reflect.getOwnPropertyDescriptor(t, k);
  } });
  const sparse = ['Pack '];
  sparse.length = 2;
  const keyed = Object.assign(['Pack '], { extra: true });
  for (const body of [lying, sparse, keyed]) {
    const source = block();
    source.slots.body = /** @type {never} */ (body);
    assert.deepEqual(refusal(() => map(source, 'web')), ['slot-data', 'block.slots.body', 'expected a dense list']);
  }
});
