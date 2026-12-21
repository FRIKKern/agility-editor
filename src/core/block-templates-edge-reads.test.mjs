import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import * as templates from './block-templates.js';

const t = /** @type {Record<string, never>} */ (/** @type {unknown} */ (templates));
/** @type {(id: string, state: unknown, opts?: unknown) => { blockIds: string[] }} */
const instantiateTemplate = t.instantiateTemplate;
/** @type {(places: unknown) => number} */ const leftEdge = t.leftEdge;
/** @type {(blocks: unknown, index: number) => unknown[]} */ const templateGroupAt = t.templateGroupAt;

const fresh = () => ({ section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } });

/** A callable proxy that counts every trap it would fire. */
function callable() {
  const traps = { count: 0 };
  const handler = new Proxy({}, { get: () => () => { traps.count++; throw new Error('trap'); } });
  return { proxy: new Proxy(() => {}, handler), traps };
}

test('a callable item is refused with the call code before any trap fires', () => {
  const area = callable(), block = callable();
  assert.throws(() => leftEdge({ a: { area: [1, area.proxy, 2, 2] } }), { code: 'template-state' });
  assert.throws(() => templateGroupAt([block.proxy], 0), { code: 'template-state' });
  assert.equal(area.traps.count + block.traps.count, 0);
});

test('planting row or col on Object.prototype moves no frame and runs no getter', () => {
  const plain = instantiateTemplate('hero', fresh(), { frame: 'compact' });
  let ran = 0;
  const names = ['row', 'col'];
  for (let i = 0; i < names.length; i++) {
    Object.defineProperty(Object.prototype, names[i], { configurable: true, get: () => (ran++, 1) });
  }
  let planted;
  try {
    planted = instantiateTemplate('hero', fresh(), { frame: 'compact' });
  } finally {
    for (let i = 0; i < names.length; i++) delete Object.prototype[names[i]];
  }
  assert.equal(ran, 0);
  assert.deepEqual(planted, plain);
});

test('an unreadable object stays refused when it is met again in the same call', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const state = fresh();
  state.doc = { a: proxy, b: proxy };
  assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
  let keys = 0;
  const lying = new Proxy({}, { ownKeys: () => { keys++; throw new Error('no keys'); } });
  state.doc = { a: lying, b: lying };
  assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
  assert.equal(keys, 1);
});
