// Every read and visit counts against one budget per call: an object's key count before any key is described, each
// public argument even when it is a primitive or left out, an own key that holds `undefined`, each comparison of a
// sort, and each path through a shared object. A read past the budget or a copy past the depth limit is one blocking
// finding that names the argument, never a quiet empty plan.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planSurfaceBuild } from './surface-plan.js';
import { field, MAX_DEPTH, MAX_STEPS } from './surface-plan-read.js';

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

test('a budget is per call: a plan after a stopped one reads in full', () => {
  const long = Array.from({ length: MAX_STEPS + 1 }, () => 'web');
  stop(planSurfaceBuild(doc, { surfaces: long }));
  assert.equal(planSurfaceBuild(doc, { surfaces: ['web'] }).ready, true);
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
