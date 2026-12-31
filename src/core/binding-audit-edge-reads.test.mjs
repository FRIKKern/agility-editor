// The binding audit's edges: holes kept exactly as a list holds them, a shared list's length charged each time it
// is met, and every snapshot visit, reference comparison and overlay candidate check charged to the call's budget.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditBindings as typed } from './binding-audit.js';

const auditBindings = /** @type {(input: unknown) => { ok: boolean, issues: Record<string, unknown>[] }} */ (
  /** @type {unknown} */ (typed));
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError
  && /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'binding-audit-unreadable';
/** @param {unknown[]} blocks @param {unknown[]} [fields] @param {unknown} [doc] */
const page = (blocks, fields = [], doc = {}) => ({ doc, schema: { fields }, surfaces: { web: { blocks } } });

test('a sparse portable-doc value keeps its length, so it is not empty', () => {
  const rich = { name: 'rich', type: 'portableDoc', title: 'Rich' };
  const block = { id: 'r', type: 'paragraph', binding: { field: 'rich' } };
  assert.deepEqual(auditBindings(page([block], [rich], { rich: { blocks: new Array(2) } })), { ok: true, issues: [] });
  assert.deepEqual(auditBindings(page([block], [rich], { rich: { blocks: [] } })).issues.map(({ code }) => code),
    ['binding-empty']);
  const holes = auditBindings(page([, { id: 'x', type: 'field-bound' }, ,]));
  assert.deepEqual(holes.issues.map(({ code, path }) => [code, path]), [['binding-missing', 'web.blocks[1].binding']]);
});

test('every reference comparison is charged: 2,000 distinct refs on one block are refused', () => {
  const refs = Array.from({ length: 2000 }, (_, i) => `f${i}`);
  assert.throws(() => auditBindings(page([{ id: 'r', type: 'paragraph', boundFieldRefs: refs }])), unreadable);
  assert.doesNotThrow(() => auditBindings(page([{ id: 'r', type: 'paragraph', boundFieldRefs: refs.slice(0, 50) }])));
});

test('every overlay candidate check is charged: 1,500 refs matched against 1,500 candidates are refused', () => {
  const refs = Array.from({ length: 1500 }, (_, i) => ({ field: `f${i}` }));
  const input = page([{ id: 'r', type: 'paragraph', boundFieldRefs: refs }]);
  const overlays = { web: { blocks: [{ id: 'r', type: 'paragraph', boundFieldRefs: [...refs].reverse() }] } };
  assert.throws(() => auditBindings({ ...input, overlays }), unreadable);
});
