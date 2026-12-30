// Field creation refuses inexact lists before any item is described, holds one read budget and one depth cap per
// call (a memo hit, a primitive and an undefined slot each spend a step, and a reused copy keeps its height), and
// refuses a cycle by name. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './field-create-read.js';
import { planFieldCreation } from './field-create.js';

/** @param {Record<string, unknown>} block */
const fixture = (block) => ({
  section: { id: 'canvas', blocks: [{ id: 'selected', type: 'paragraph', text: 'Body', ...block }] },
  schema: { type: 'page', fields: /** @type {unknown[]} */ ([]) },
  doc: /** @type {Record<string, unknown>} */ ({}),
});
/** @param {unknown} state @param {unknown} [options] */
const plan = (state, options) =>
  planFieldCreation(/** @type {never} */ (state), 'selected', /** @type {never} */ (options));

test('a primitive and an undefined slot each spend a step, and each call has its own budget', () => {
  const half = Math.ceil(STEPS / 2) + 10;
  assert.throws(() => plan(fixture({ extra: new Array(half).fill(0) })), { code: 'field-state' });
  assert.throws(() => plan(fixture({ extra: new Array(half).fill(undefined) })), { code: 'field-state' });
  // Each call alone stays under the budget; the two together would not.
  const part = new Array(Math.floor(STEPS * 0.3)).fill(0);
  for (let i = 0; i < 2; i++) assert.equal(plan(fixture({ extra: part })).type, 'text');
});

test('refuses a chain past DEPTH, a reused copy that would nest past it, and a cycle', () => {
  /** @param {number} levels @param {unknown} [end] */
  const chain = (levels, end = 'end') => {
    let value = end;
    for (let i = 0; i < levels; i++) value = { next: value };
    return value;
  };
  assert.throws(() => plan(fixture({ extra: chain(DEPTH) })), { code: 'field-state', message: /deeper/ });
  assert.equal(plan(fixture({ extra: chain(DEPTH - 10) })).type, 'text');
  const tall = chain(DEPTH - 100);
  assert.equal(plan(fixture({ extra: tall, more: tall })).type, 'text');
  const deeper = { code: 'field-state', message: /deeper/ };
  assert.throws(() => plan(fixture({ extra: tall, more: chain(120, tall) })), deeper);
  const empty = {};
  assert.equal(plan(fixture({ extra: empty, more: chain(DEPTH - 10, empty) })).type, 'text');
  /** @type {Record<string, unknown>} */ const loop = { name: 'loop' };
  loop.self = loop;
  assert.throws(() => plan(fixture({ extra: loop })), { code: 'block', message: /cycle/ });
});
