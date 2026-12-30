// effectiveFrame, availableFrames, resolvePlaces, placeOf and tokenVar read a section as own data: no prototype,
// getter or throwing proxy supplies a frame, a reference, places or columns, each (object, key) and each key list is
// read once per call even when frames are shared, and built-ins replaced after load change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveFrame, resolvePlaces } from './frames.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const keys = Object.keys, hasOwn = Object.hasOwn;

/** A wide-only section: its compact frame is implied and drawn from the M0 suggestion. @returns {any} */
const section = (frames = wideOnly()) => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }, { type: 'text', id: 'b2' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames },
});
/** @returns {any} */
const wideOnly = () => ({ wide: { cols: 12, ref: true, places: { b1: { area: [1, 1, 3, 7] },
  b2: { area: [1, 7, 3, 13] } } } });
const M0 = resolvePlaces(section(), 'compact');

/** Runs `fn` with each [obj, key, value] set, then puts back what was there.
 * @param {[any, PropertyKey, unknown][]} list @param {() => any} fn @returns {any} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const [obj, key, value] = list[0], was = describe(obj, key);
  define(obj, key, { value, writable: true, configurable: true });
  try {
    return patched(list.slice(1), fn);
  } finally {
    if (was) define(obj, key, was);
    else delete obj[key];
  }
}

test('a prototype names no frame, no reference frame and no columns', () => {
  const bare = section();
  delete bare.layout.frames;
  const inherited = patched([[Object.prototype, 'frames', wideOnly()]], () => effectiveFrame(bare, 'compact'));
  const two = section({ a: { cols: 8 }, b: { cols: 12, ref: true } });
  const ref = patched([[Object.prototype, 'ref', true]], () => effectiveFrame(two, 'nope'));
  const cols = patched([[Object.prototype, 'cols', 4]], () => resolvePlaces(section(), 'compact'));
  assert.equal(inherited, 'compact', 'an inherited frames record named a frame');
  assert.equal(ref, 'b', 'an inherited ref made the first frame the reference');
  assert.deepEqual(cols, M0, 'inherited columns drew the derived frame');
  assert.equal(hasOwn(Object.prototype, 'cols'), false);
});
