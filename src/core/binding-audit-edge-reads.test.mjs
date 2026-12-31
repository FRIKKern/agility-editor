// The binding audit's edges: holes kept exactly as a list holds them, a shared list's length charged each time it
// is met, and every snapshot visit, reference comparison and overlay candidate check charged to the call's budget.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditBindings as typed } from './binding-audit.js';
import { auditReader } from './binding-audit-read.js';

const auditBindings = /** @type {(input: unknown) => { ok: boolean, issues: Record<string, unknown>[] }} */ (
  /** @type {unknown} */ (typed));
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError
  && /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'binding-audit-unreadable';
/** @param {unknown[]} blocks @param {unknown[]} [fields] @param {unknown} [doc] */
const page = (blocks, fields = [], doc = {}) => ({ doc, schema: { fields }, surfaces: { web: { blocks } } });

test('a copied list keeps its length and every hole, trailing holes included', () => {
  const copy = /** @type {unknown[]} */ (auditReader().copy([, 'a', , ,]));
  assert.equal(copy.length, 4);
  assert.deepEqual(Object.keys(copy), ['1']);
  assert.equal(/** @type {unknown[]} */ (auditReader().copy(new Array(2))).length, 2);
});

test('sparse boundFieldRefs report each hole as a bad path, as before', () => {
  const { issues } = auditBindings(page([{ id: 'r', type: 'paragraph', boundFieldRefs: new Array(2) }]));
  assert.deepEqual(issues.map(({ code, path }) => [code, path]), [
    ['binding-path', 'web.blocks[0].boundFieldRefs[0]'], ['binding-path', 'web.blocks[0].boundFieldRefs[1]'],
  ]);
});

test('a sparse portable-doc value keeps its length, so it is not empty', () => {
  const rich = { name: 'rich', type: 'portableDoc', title: 'Rich' };
  const block = { id: 'r', type: 'paragraph', binding: { field: 'rich' } };
  assert.deepEqual(auditBindings(page([block], [rich], { rich: { blocks: new Array(2) } })), { ok: true, issues: [] });
  assert.deepEqual(auditBindings(page([block], [rich], { rich: { blocks: [] } })).issues.map(({ code }) => code),
    ['binding-empty']);
  const holes = auditBindings(page([, { id: 'x', type: 'field-bound' }, ,]));
  assert.deepEqual(holes.issues.map(({ code, path }) => [code, path]), [['binding-missing', 'web.blocks[1].binding']]);
});

test('a shared list charges its length each time it is met: 350,000 refs to one empty list are refused', () => {
  const empty = /** @type {unknown[]} */ ([]);
  assert.throws(() => auditBindings(page([], [], { many: new Array(350000).fill(empty) })), unreadable);
  assert.doesNotThrow(() => auditBindings(page([], [], { many: new Array(300000).fill(empty) })));
});

test('every snapshot visit is charged: 1,025 blocks sharing 1,024 snapshots are refused', () => {
  const snapshot = { field: { name: 'a', type: 'text' }, value: 'Visit' };
  const block = { id: 'b', type: 'heading', boundFields: new Array(1024).fill(snapshot) };
  const fields = [{ name: 'a', type: 'text', title: 'A' }];
  const started = Date.now();
  assert.throws(() => auditBindings(page(new Array(1025).fill(block), fields, { a: 'Visit' })), unreadable);
  assert.ok(Date.now() - started < 5000);
  assert.doesNotThrow(() => auditBindings(page(new Array(4).fill(block), fields, { a: 'Visit' })));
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
