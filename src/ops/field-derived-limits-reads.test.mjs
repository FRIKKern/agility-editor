import assert from 'node:assert/strict';
import test from 'node:test';
import * as derived from './field-derived.js';
import { MAX_DEPTH } from './field-derived-read.js';

/** The verbs as untyped runtime entry points: these tests hand them what no type allows. */
const evaluateDerivedFields = /** @type {(...args: unknown[]) => ReturnType<typeof derived.evaluateDerivedFields>} */ (
  derived.evaluateDerivedFields);
const explainDerivedValue = /** @type {(...args: unknown[]) => ReturnType<typeof derived.explainDerivedValue>} */ (
  derived.explainDerivedValue);
const codeOf = (result) => result.findings[0]?.code;

/** `levels` records, one inside the next, holding `leaf` at `v.v...v.x`. */
function nest(levels, leaf) {
  /** @type {object} */ let value = { x: leaf };
  for (let i = 0; i < levels; i++) value = { v: value };
  return value;
}
const deep = (levels) => `${'v.'.repeat(levels)}x`;

test('depth is checked on every visit of the doc, a record past MAX_DEPTH refused', () => {
  const at = (levels) => evaluateDerivedFields({ a: `{{${deep(levels)}}}` }, nest(levels, 'leaf'));
  // The leaf is visited one level below the last record.
  assert.deepEqual(at(MAX_DEPTH - 1).values, { a: 'leaf' });
  assert.equal(codeOf(at(MAX_DEPTH)), 'derived-doc');
  assert.equal(codeOf(at(5000)), 'derived-doc');
  // A path that leaves the doc early reads nothing past it: still missing, not too deep.
  assert.equal(codeOf(evaluateDerivedFields({ a: `{{${deep(MAX_DEPTH + 5)}}}` }, { v: 1 })), 'derived-missing');
});
