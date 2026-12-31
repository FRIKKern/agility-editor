// applyTastePreset reads the artifact as own data only, with built-ins taken at load: a replaced built-in or a
// polluted prototype never changes a copy, each object is described once per call however often it is met, a hostile
// or revoked proxy is refused with a fresh TypeError, and a list's length, nesting and size are bounded.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTastePreset } from './taste-presets.js';

const ownKeys = Reflect.ownKeys, isFrozen = Object.isFrozen;

test('a list is its own data length from 0 to 65535', () => {
  const most = Array.from({ length: 65535 }, (_, i) => i);
  assert.equal(applyTastePreset({ most }, 'editorial', 'web').candidate.ir.most.length, 65535);
  assert.throws(() => applyTastePreset({ items: [...most, 65535] }, 'editorial', 'web'),
    /^TypeError: checkpoint\.items: expected a dense list$/);
  // A length the get trap answers is not the list's own: the descriptor's is.
  const lying = new Proxy(['one'], { get: (t, key, r) => key === 'length' ? 5 : Reflect.get(t, key, r) });
  assert.deepEqual(applyTastePreset({ lying }, 'editorial', 'web').candidate.ir, { lying: ['one'] });
});

test('nesting past 1024 levels and artifacts past 1,000,000 values are refused, not walked', () => {
  /** @param {number} levels */
  const chain = (levels) => {
    /** @type {any} */ let value = { stage: 1 };
    for (let i = 1; i < levels; i += 1) value = { c: value };
    return value;
  };
  assert.equal(applyTastePreset(chain(1024), 'editorial', 'web').checkpoint.stage, 1);
  assert.throws(() => applyTastePreset(chain(1025), 'editorial', 'web'),
    /^TypeError: checkpoint(\.c){1024}: expected JSON data at most 1024 levels deep$/);
  /** @type {any} */ let shared = { v: 1 };
  for (let i = 0; i < 20; i += 1) shared = { a: shared, b: shared };
  assert.throws(() => applyTastePreset(shared, 'editorial', 'web'), /: expected at most 1000000 values$/);
  /** @type {any} */ let small = { v: 1 };
  for (let i = 0; i < 8; i += 1) small = { a: small, b: small };
  const { ir } = applyTastePreset(small, 'editorial', 'web').checkpoint;
  assert.deepEqual(ir, JSON.parse(JSON.stringify(small)));
  assert.notEqual(/** @type {any} */ (ir).a, /** @type {any} */ (ir).b);
});
