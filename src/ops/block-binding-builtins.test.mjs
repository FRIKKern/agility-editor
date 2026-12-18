// applyBlockBinding takes its built-ins at load and defines data with descriptors that have no prototype, so a page
// that later plants `get`/`set` on Object.prototype or replaces Set.prototype.has, Array.prototype.some, Object.keys
// or Reflect.ownKeys changes no result. Every plant is removed in try/finally.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBlockBinding as apply } from './block-binding.js';
import { OpRefused } from './place.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} section
 * @param {unknown} op */
const applyBlockBinding = (section, op) => apply(/** @type {any} */ (section), /** @type {any} */ (op));

const section = () => ({
  type: 'section', id: 's1',
  blocks: [
    { type: 'heading', id: 'h1', heading: 'Welcome' },
    { type: 'paragraph', id: 'p1', text: 'Body', binding: { field: 'summary' } },
  ],
});

/** A set-block-binding op on `id` for the `title` field. */
const setOp = (id = 'h1') => ({ op: 'set-block-binding', id, field: 'title' });

/** Runs `run` with `key` set to `value` on `owner`, then puts back what was there whatever happens.
 * @param {any} owner @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(owner, key, value, run) {
  const prior = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { configurable: true, enumerable: false, writable: true, value });
  try {
    run();
  } finally {
    delete owner[key];
    if (prior) Object.defineProperty(owner, key, prior);
  }
}

/** @param {() => unknown} fn @param {string} code */
function refuses(fn, code) {
  /** @type {any} */ let thrown = 'nothing';
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof OpRefused, `expected an OpRefused, got ${String(thrown)}`);
  assert.equal(thrown.code, code);
}

test('an inherited get or set never makes a descriptor an accessor, so a valid op still binds', () => {
  const stored = { op: 'clear-block-binding', id: 'p1' };
  for (const key of ['get', 'set']) {
    /** @type {any} */ let set;
    /** @type {any} */ let clear;
    /** @type {unknown} */ let thrown;
    polluted(Object.prototype, key, () => undefined, () => {
      try {
        set = applyBlockBinding(section(), setOp());
        clear = applyBlockBinding(section(), stored);
      } catch (error) {
        thrown = error;
      }
    });
    assert.equal(thrown, undefined, `Object.prototype.${key} threw ${String(thrown)}`);
    const heading = { type: 'heading', id: 'h1', heading: 'Welcome', binding: { field: 'title' } };
    assert.deepEqual(set.section.blocks[0], heading);
    assert.deepEqual(set.inverse, { op: 'clear-block-binding', id: 'h1' });
    assert.deepEqual(clear.section.blocks[1], { type: 'paragraph', id: 'p1', text: 'Body' });
    assert.deepEqual(clear.inverse, { op: 'set-block-binding', id: 'p1', field: 'summary' });
  }
});

test('a replaced Set.prototype.has, Array.prototype.some, Object.keys or Reflect.ownKeys never acts', () => {
  let asked = 0;
  const yes = () => (asked++, true), no = () => (asked++, false), keys = () => (asked++, []);
  /** @type {any[]} */ const results = [];
  /** @param {any} proto @param {string} key @param {unknown} value @param {() => void} run */
  const swapped = (proto, key, value, run) => polluted(proto, key, value, () => {
    try {
      run();
    } catch (error) {
      results.push(error);
    }
  });
  // A has that says yes to everything must not let an unknown verb, mode or binding slot through.
  swapped(Set.prototype, 'has', yes, () => {
    refuses(() => applyBlockBinding(section(), { op: 'evil', id: 'h1', field: 'title' }), 'op');
    refuses(() => applyBlockBinding(section(), { ...setOp(), mode: 'evil' }), 'binding-type');
    const odd = section();
    /** @type {any} */ (odd.blocks[1].binding).extra = 1;
    refuses(() => applyBlockBinding(odd, setOp('p1')), 'binding');
  });
  // A has that says no to everything must not refuse a valid op.
  swapped(Set.prototype, 'has', no, () => {
    results.push(applyBlockBinding(section(), { ...setOp('p1'), mode: 'rich' }));
  });
  // A some that finds nothing must not let a stray slot in a stored binding through.
  swapped(Array.prototype, 'some', no, () => {
    const odd = section();
    /** @type {any} */ (odd.blocks[1].binding).extra = 1;
    refuses(() => applyBlockBinding(odd, setOp('p1')), 'binding');
  });
  // Object.keys and Reflect.ownKeys that list nothing must not hide a stored binding's slots or a section's blocks.
  swapped(Object, 'keys', keys, () => {
    const odd = section();
    /** @type {any} */ (odd.blocks[1].binding).extra = 1;
    refuses(() => applyBlockBinding(odd, setOp('p1')), 'binding');
  });
  swapped(Reflect, 'ownKeys', keys, () => {
    results.push(applyBlockBinding(section(), setOp()));
  });
  assert.equal(asked, 0, 'no replaced built-in was called');
  assert.equal(results.length, 2, `expected 2 results, got ${results.map(String)}`);
  assert.deepEqual(results[0].section.blocks[1].binding, { field: 'title', mode: 'rich' });
  assert.deepEqual(results[1].section.blocks[0].binding, { field: 'title' });
});

test('every plant is gone again', () => {
  for (const key of ['get', 'set']) assert.equal(Object.hasOwn(Object.prototype, key), false, key);
  assert.equal(new Set(['a']).has('b'), false);
  assert.equal([1].some((n) => n === 2), false);
  assert.deepEqual(Object.keys({ a: 1 }), ['a']);
  assert.deepEqual(Reflect.ownKeys({ a: 1 }), ['a']);
});
