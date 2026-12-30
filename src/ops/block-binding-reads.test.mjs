import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBlockBinding as apply } from './block-binding.js';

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

test('a hardened read keeps a plain section, its other blocks and a __proto__ key as they were', () => {
  const before = section();
  Object.defineProperty(before.blocks[0], '__proto__', { value: 'kept', enumerable: true, writable: true,
    configurable: true });
  const { section: after, inverse } = applyBlockBinding(before, setOp());
  assert.equal(Object.getPrototypeOf(after), Object.prototype);
  assert.equal(Object.getPrototypeOf(after.blocks[0]), Object.prototype);
  assert.equal(Object.getOwnPropertyDescriptor(after.blocks[0], '__proto__')?.value, 'kept');
  assert.equal(after.blocks[1], before.blocks[1]);
  assert.ok(Array.isArray(after.blocks));
  assert.deepEqual(inverse, { op: 'clear-block-binding', id: 'h1' });
});
