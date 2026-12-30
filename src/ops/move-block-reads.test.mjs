import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyMoveBlock } from './move-block.js';
import { OpRefused } from './place.js';

const ownKeys = Reflect.ownKeys;
const assign = Object.assign, create = Object.create;
const hasOwn = Object.hasOwn, ProxyCtor = Proxy;
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'a', type: 'heading', heading: 'Reading order' }, { id: 'b', type: 'divider' }, { id: 'c', type: 'divider' },
], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } } }, relations: [] } });
const op = (/** @type {object} */ more = {}) => ({ op: 'move-block', id: 'a', to: 2, ...more });

/** What `run` throws. @param {() => unknown} run @returns {unknown} */
function thrown(run) {
  try { run(); } catch (error) { return error; }
  return undefined;
}

/** The refusal `run` throws (or `run` when it is one already thrown), checked as an OpRefused with own fields.
 * @param {unknown} run */
function refusal(run) {
  const caught = typeof run === 'function' ? thrown(/** @type {() => unknown} */ (run)) : run;
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  equal(caught.name, 'OpRefused');
  return caught.code;
}

test('hostile and revoked proxies come back as refusals, never as their own errors', () => {
  const trap = () => { throw new Error('a trap ran'); };
  const gone = ProxyCtor.revocable(op(), {});
  gone.revoke();
  equal(refusal(() => applyMoveBlock(section(), gone.proxy)), 'op');
  equal(refusal(() => applyMoveBlock(new ProxyCtor(section(), { getPrototypeOf: trap }), op())), 'section');
  equal(refusal(() => applyMoveBlock(section(), new ProxyCtor(op(), { getOwnPropertyDescriptor: trap }))), 'op');
  const list = ProxyCtor.revocable([], {});
  list.revoke();
  equal(refusal(() => applyMoveBlock({ ...section(), blocks: list.proxy }, op())), 'section');
  const loud = { ...section(), blocks: new ProxyCtor(section().blocks, { getOwnPropertyDescriptor: trap }) };
  equal(refusal(() => applyMoveBlock(loud, op())), 'section');
  const keyless = new ProxyCtor(section(), { ownKeys: trap });
  equal(refusal(() => applyMoveBlock(keyless, op())), 'section');
  const sealed = { ...section(), blocks: [section().blocks[0], new ProxyCtor({ id: 'b' }, { ownKeys: trap })] };
  const findings = validateSection(sealed), unread = thrown(() => applyMoveBlock(sealed, op({ to: 1 })));
  deepEqual(findings, [{ code: 'section', path: '', message: 'a section is data the validator can read' }]);
  equal(refusal(unread), 'invalid');
  deepEqual(/** @type {{ findings: unknown }} */ (unread).findings, findings);
  const block = new ProxyCtor({ id: 'b', type: 'divider' }, { get: trap });
  const quiet = applyMoveBlock({ ...section(), blocks: [section().blocks[0], block] }, op({ to: 1 }));
  equal(quiet.section.blocks[0], block);
});
