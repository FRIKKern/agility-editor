// The binding audit's edges: holes kept exactly as a list holds them, a shared list's length charged each time it
// is met, and every snapshot visit, reference comparison and overlay candidate check charged to the call's budget.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditBindings as typed } from './binding-audit.js';

const auditBindings = /** @type {(input: unknown) => { ok: boolean, issues: Record<string, unknown>[] }} */ (
  /** @type {unknown} */ (typed));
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
