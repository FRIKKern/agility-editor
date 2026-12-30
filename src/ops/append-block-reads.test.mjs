import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { applyAppendBlock } from './append-block.js';
import { OpRefused } from './place.js';

const ownKeys = Reflect.ownKeys;
const assign = Object.assign, create = Object.create;
const hasOwn = Object.hasOwn;
const op = () => ({ op: 'append-block', block: { id: 'b9', type: 'divider' } });
/** @returns {any} */
const section = () => ({ id: 's1', type: 'section', blocks: [{ id: 'b1', type: 'paragraph' }] });

/** What `run` throws. @param {() => unknown} run @returns {any} */
function thrown(run) {
  try { run(); } catch (error) { return error; }
  return undefined;
}

/** The refusal `run` throws, or `run` itself when it is one already thrown, checked as an OpRefused with own data
 * fields. @param {(() => unknown) | Error} run */
function refusal(run) {
  const caught = typeof run === 'function' ? thrown(run) : run;
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  equal(caught.name, 'OpRefused');
  deepEqual(caught.findings, []);
  return { code: caught.code, message: caught.message };
}

test('a section the op names that cannot become text is still shown in the refusal', () => {
  const named = { toString() { throw new Error('toString ran'); } };
  deepEqual(refusal(() => applyAppendBlock(section(), { ...op(), section: Symbol('x') })),
    { code: 'section', message: 'the op is for section Symbol(x), not s1' });
  deepEqual(refusal(() => applyAppendBlock(section(), { ...op(), section: named })),
    { code: 'section', message: 'the op is for section an object, not s1' });
  deepEqual(refusal(() => applyAppendBlock({ ...section(), id: () => 's1' }, { ...op(), section: 's1' })),
    { code: 'section', message: 'the op is for section s1, not a function' });
});
