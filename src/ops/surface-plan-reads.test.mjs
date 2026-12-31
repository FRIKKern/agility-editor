// The plan reads its document and options once per call as own data: no getter, setter, planted prototype key, lying
// list or proxy trap decides a report, a failing proxy is asked once per call, and built-ins replaced after load
// change nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planSurfaceBuild } from './surface-plan.js';

/** @typedef {Parameters<typeof planSurfaceBuild>[1]} Options */
/** @param {unknown} value */
const asOptions = (value) => /** @type {Options} */ (value);

const doc = () => ({ blocks: [{ type: 'heading', id: 'title', binding: { field: 'hero', mode: 'text' } },
  { type: 'action', id: 'next', label: 'Continue', href: '/next' }] });
const fields = () => [{ blockId: 'title', field: 'hero' }];
const options = () => ({ schema: { type: 'page', fields: [{ name: 'hero', type: 'string', title: 'Hero' }] },
  values: { hero: 'Home' }, evidence: { mail: { checkpoint: { fields: fields(), parity: { ok: true } } },
    tui: { checkpoint: { fields: fields(), parity: { ok: true } } } } });
/** The blocking findings' codes and paths. @param {ReturnType<typeof planSurfaceBuild>} plan */
const blocking = (plan) => plan.diagnostics.filter(({ severity }) => severity === 'blocking')
  .map(({ code, path }) => [code, path]);

const objectProto = /** @type {Record<string, unknown>} */ (Object.prototype);
const arrayProto = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));

test('getters, setters and planted prototype keys supply nothing', () => {
  let ran = 0;
  const raw = options();
  Object.defineProperty(raw, 'surfaces', { get: () => { ran += 1; return []; }, enumerable: true });
  const source = doc();
  Object.defineProperty(source.blocks[1], 'id', { get: () => { ran += 1; return 'title'; }, enumerable: true });
  objectProto.surfaces = ['pdf'];
  objectProto.evidence = { mail: { taste: { ok: false } } };
  arrayProto.blocks = [];
  try {
    const plan = planSurfaceBuild(source, asOptions(raw));
    assert.equal(ran, 0);
    assert.deepEqual(blocking(plan), [['block-identity', 'doc.blocks[1]']]);
    assert.equal(planSurfaceBuild(doc(), asOptions(options())).ready, true);
  } finally {
    delete objectProto.surfaces;
    delete objectProto.evidence;
    delete arrayProto.blocks;
  }
});

test('a list with a key no list holds, a Symbol key or an accessor index is no list', () => {
  const extra = Object.assign(doc().blocks, { note: 'x' });
  const symbol = Object.assign(doc().blocks, { [Symbol('s')]: 1 });
  const accessor = doc().blocks;
  Object.defineProperty(accessor, 1, { get: () => ({ type: 'text', id: 'late' }), enumerable: true });
  for (const blocks of [extra, symbol, accessor]) {
    const plan = planSurfaceBuild({ blocks }, { surfaces: ['web'] });
    assert.deepEqual(plan.diagnostics.map(({ code }) => code), ['block-list', 'empty-web']);
  }
});

test('options that are no record read as none, and defaults are fresh for every call', () => {
  const plain = planSurfaceBuild(doc(), undefined);
  for (const given of [null, 5, 'web', [], () => {}]) {
    assert.deepEqual(planSurfaceBuild(doc(), asOptions(given)), plain);
  }
  plain.builds[0].steps.length = 0;
  plain.diagnostics.push(plain.diagnostics[0]);
  assert.deepEqual(planSurfaceBuild(doc(), undefined).builds[0].steps.length, 3);
  assert.equal(planSurfaceBuild(doc(), undefined).diagnostics.length, plain.diagnostics.length - 1);
});
