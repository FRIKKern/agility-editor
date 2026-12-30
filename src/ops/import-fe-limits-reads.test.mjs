import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './import-fe.js';
import { DEPTH, STEPS } from './import-fe-read.js';

/** Each export, taking caller data of any shape, as page code may pass it.
 * @template {(...args: never[]) => unknown} F @param {F} fn */
const loose = (fn) => /** @type {(...args: unknown[]) => ReturnType<F>} */ (/** @type {unknown} */ (fn));
const importFluidSection = loose(typed.importFluidSection), auditFluidImport = loose(typed.auditFluidImport);

const source = () => ({ id: 's', blocks: [{ id: 'a', type: 'paragraph',
  wide: { rowStart: 1, colStart: 1, rowEnd: 3, colEnd: 5 } }] });
/** `count` lists wrapped around a zero. @param {number} count @returns {unknown} */
const nest = (count) => count === 0 ? 0 : [nest(count - 1)];
/** @param {string | RegExp} message */
const refused = (message) => ({ name: 'OpRefused', code: 'fluid-import', message });

test('data nested past DEPTH refuses as too deep, and data at DEPTH reads to the next refusal', () => {
  assert.throws(() => importFluidSection({ ...source(), extra: nest(DEPTH - 1) }),
    refused('source: expected a plain record with supported fields'));
  assert.throws(() => importFluidSection({ ...source(), extra: nest(DEPTH) }),
    refused(new RegExp(`^source(\\.extra)(\\.0)+: expected data at most ${DEPTH} deep$`)));
  const audit = auditFluidImport({ blocks: nest(DEPTH + 1) });
  assert.equal(audit.findings[0].message, `expected data at most ${DEPTH} deep`);
});

test('every own key and every key comparison is charged: a wide record refuses where a long list does not', () => {
  const count = 60000;
  const wide = {};
  for (let i = 0; i < count; i++) wide[`k${(i * 7919) % count}`] = i;
  assert.throws(() => importFluidSection({ ...source(), extra: wide }), refused(/^source\.extra: expected at most/));
  assert.throws(() => importFluidSection({ ...source(), extra: Array.from({ length: count }, () => 1) }),
    refused('source: expected a plain record with supported fields'));
  const keyed = new Proxy({}, { ownKeys: () => Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor() { throw new Error('described before the keys were charged'); } });
  assert.throws(() => importFluidSection(keyed), refused(`source: expected at most ${STEPS} reads`));
});
