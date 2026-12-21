// Every read and visit counts against one budget per call: an object's key count before any key is described, each
// public argument even when it is a primitive or left out, an own key that holds `undefined`, each comparison of a
// sort, and each path through a shared object. A read past the budget or a copy past the depth limit is one blocking
// finding that names the argument, never a quiet empty plan.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planSurfaceBuild } from './surface-plan.js';
import { charge, copyOf, field, MAX_DEPTH, MAX_STEPS, newReads, own, sorted } from './surface-plan-read.js';

/** @typedef {Parameters<typeof planSurfaceBuild>[1]} Options */
/** @param {unknown} value */
const asOptions = (value) => /** @type {Options} */ (value);
const doc = { blocks: [{ type: 'paragraph', id: 'body' }] };

/** The one finding of a stopped plan. @param {ReturnType<typeof planSurfaceBuild>} plan */
function stop(plan) {
  assert.equal(plan.ready, false);
  assert.deepEqual(plan.builds, []);
  assert.deepEqual(plan.requiredFields, []);
  assert.equal(plan.diagnostics.length, 1);
  const [{ code, path, severity }] = plan.diagnostics;
  return [code, path, severity];
}

test('a key list past the budget stops before a single descriptor trap runs', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_STEPS + 1 }, (_, i) => `k${i}`);
  const values = new Proxy({}, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: () => { described += 1; return undefined; },
  });
  assert.deepEqual(stop(planSurfaceBuild(doc, asOptions({ values }))), ['read-steps', 'values', 'blocking']);
  assert.equal(described, 0);
});

test('a list too long to read, in any argument, stops with read-steps named by that argument', () => {
  const long = Array.from({ length: MAX_STEPS + 1 }, () => 'web');
  assert.deepEqual(stop(planSurfaceBuild(doc, { surfaces: long })), ['read-steps', 'surfaces', 'blocking']);
  const blocks = Array.from({ length: MAX_STEPS }, (_, i) => ({ type: 'text', id: `b${i}` }));
  assert.deepEqual(stop(planSurfaceBuild({ blocks }, { surfaces: ['web'] })), ['read-steps', 'doc', 'blocking']);
});

test('a shared object costs one visit per path, so a small DAG that expands past the budget stops', () => {
  /** @type {unknown} */ let node = { leaf: 1 };
  for (let i = 0; i < 20; i++) node = { a: node, b: node };
  assert.deepEqual(stop(planSurfaceBuild(doc, asOptions({ evidence: { mail: node } }))),
    ['read-steps', 'evidence', 'blocking']);
});

test('a copy past the depth limit stops with read-depth; a cycle is cut to null', () => {
  /** @type {Record<string, unknown>} */ let deep = { type: 'paragraph', id: 'leaf' };
  for (let i = 0; i <= MAX_DEPTH; i++) deep = { type: 'section', id: `s${i}`, blocks: [deep] };
  const deeper = planSurfaceBuild({ blocks: [deep] }, { surfaces: ['web'] });
  assert.deepEqual(stop(deeper), ['read-depth', 'doc', 'blocking']);
  /** @type {Record<string, unknown>} */ const cycle = { type: 'section', id: 'loop' };
  cycle.blocks = [cycle];
  const plan = planSurfaceBuild({ blocks: [cycle, ...doc.blocks] }, { surfaces: ['web'] });
  assert.deepEqual(plan.diagnostics.map(({ code, path }) => [code, path]),
    [['block-identity', 'doc.blocks[0].blocks[0]']]);
});

test('primitives, absent keys, keys that hold undefined and Symbol keys are all charged', () => {
  const reads = newReads();
  copyOf(reads, 5);
  assert.equal(reads.steps, 1);
  field(reads, undefined, 'x');
  assert.equal(reads.steps, 2);
  const record = { gone: undefined, [Symbol('s')]: 1 };
  field(reads, record, 'missing');
  assert.equal(reads.steps, 3 + 3);
  field(reads, record, 'gone');
  assert.equal(reads.steps, 7);
  own(reads, null, 'x');
  assert.equal(reads.steps, 8);
  charge(reads, MAX_STEPS - 8);
  assert.throws(() => charge(reads));
  assert.equal(reads.stop, 'read-steps');
});

test('every sort comparison is charged, and the sort is stable and n log n', () => {
  const reads = newReads();
  const list = Array.from({ length: 64 }, (_, i) => (i * 37) % 64);
  const out = sorted(reads, list, (a, b) => a < b);
  assert.deepEqual(out, [...list].sort((a, b) => a - b));
  assert.ok(reads.steps > 0 && reads.steps <= 64 * 6);
  assert.deepEqual(list[0], 0);
  const unexpected = Array.from({ length: 40 }, (_, i) => ({ blockId: 'body', field: `f${(i * 7) % 40}` }));
  const plan = planSurfaceBuild(doc, asOptions({ surfaces: ['tui'], evidence: { tui: { checkpoint: {
    fields: unexpected, parity: { ok: true } } } } }));
  const fields = plan.builds[1].coverage.unexpected.map(({ field: name }) => name);
  assert.deepEqual(fields, unexpected.map(({ field: name }) => name).sort());
});

test('a budget is per call: a plan after a stopped one reads in full', () => {
  const long = Array.from({ length: MAX_STEPS + 1 }, () => 'web');
  stop(planSurfaceBuild(doc, { surfaces: long }));
  assert.equal(planSurfaceBuild(doc, { surfaces: ['web'] }).ready, true);
});

test('a budget stop names the argument being read, not the last option copied', () => {
  const plan = planSurfaceBuild(doc, { surfaces: Array.from({ length: 35000 }, () => 'web') });
  assert.deepEqual(stop(plan), ['read-steps', 'surfaces', 'blocking']);
});

test('each binding check charges the schema scan it makes, so fields times blocks is bounded', () => {
  /** @param {number} count @param {number} blocks */
  const input = (count, blocks) => [{
    blocks: Array.from({ length: blocks }, (_, i) => ({ type: 'heading', id: `b${i}`, binding: { field: 'f0' } })),
  }, { surfaces: ['web'], values: { f0: 'Hi' }, schema: { type: 'page',
    fields: Array.from({ length: count }, (_, i) => ({ name: `f${i}`, type: 'string', title: `F${i}` })) } }];
  const [bigDoc, bigOptions] = input(400, 300);
  assert.deepEqual(stop(planSurfaceBuild(bigDoc, asOptions(bigOptions))), ['read-steps', 'doc', 'blocking']);
  const [smallDoc, smallOptions] = input(40, 30);
  assert.equal(planSurfaceBuild(smallDoc, asOptions(smallOptions)).ready, true);
});

test('a wide field record is copied once, not once per bound block', () => {
  /** @type {Record<string, unknown>[]} */ const fields = [];
  for (let f = 0; f < 4; f++) {
    /** @type {Record<string, unknown>} */ const wide = { name: `f${f}`, type: 'string', title: `F${f}` };
    for (let k = 0; k < 5000; k++) wide[`x${k}`] = k;
    fields.push(wide);
  }
  const blocks = Array.from({ length: 400 }, (_, i) => ({ type: 'heading', id: `b${i}`, binding: { field: 'f0' } }));
  const started = performance.now();
  const plan = planSurfaceBuild({ blocks }, asOptions({ surfaces: ['web'], values: { f0: 'Hi' },
    schema: { type: 'page', fields } }));
  assert.equal(plan.ready, true);
  assert.ok(performance.now() - started < 1500, 'bounded by the copy, not by blocks times field width');
});
