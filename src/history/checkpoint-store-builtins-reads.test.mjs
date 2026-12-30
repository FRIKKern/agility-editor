// The Stage 1 checks lean on modules that call some built-ins live, so a page that replaced, removed or added a
// member of one after load gets a refusal, never a trusted store of data those checks would have refused. Stage 2
// checks and content ids run on built-ins taken at load, so every id stays the same.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createCheckpointStore, saveCheckpoint } from './checkpoint-store.js';

const REPLACED = /^TypeError: snapshot: a built-in the Stage 1 checks lean on was changed$/;

/** @param {unknown} [meta] */
const stageOne = (meta = 'note') => ({
  stage: 1, docId: 'story', doc: { blocks: [], meta, type: 'page' }, schema: { fields: [], type: 'page' }, values: {},
});
const link = () => ({ stage: 1, docId: 'story', doc: { type: 'page', blocks: [] },
  schema: { type: 'page', fields: [{ name: 'link', title: 'Link', type: 'url' }] }, values: { link: 'https://' } });
const layout = () => ({ stage: 1, docId: 'story', schema: { type: 'page', fields: [] }, values: {},
  doc: { type: 'page', sections: [{ id: 'a', blocks: [], layout: { mode: 'place', relations: [{ rel: 'bogus' }],
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 12, ref: true } } } }] } });
const mode = () => ({ stage: 1, docId: 'story',
  doc: { type: 'page', blocks: [{ id: 'a', type: 'heading', binding: { field: 'title', mode: 'nonsense' } }] },
  schema: { type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] }, values: {} });
/** Keys sorted at every level, as the store copies. @param {unknown} value @returns {unknown} */
function sortedCopy(value) {
  if (Array.isArray(value)) return value.map(sortedCopy);
  if (value === null || typeof value !== 'object') return value;
  const record = /** @type {Record<string, unknown>} */ (value);
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, sortedCopy(record[key])]));
}
/** @param {unknown} value */
const idOf = (value) => `checkpoint-v1-${createHash('sha256').update(JSON.stringify(sortedCopy(value))).digest('hex')}`;

/** Runs `work` with each [target, key, value] defined in place, and puts every one back after.
 * @param {[object, PropertyKey, unknown][]} plants @param {() => void} work */
function planted(plants, work) {
  const before = plants.map(([target, key]) => Reflect.getOwnPropertyDescriptor(target, key));
  try {
    // Indexed, not destructured: a planted iterator would otherwise feed the loop itself.
    for (let i = 0; i < plants.length; i++) {
      Reflect.defineProperty(plants[i][0], plants[i][1], { value: plants[i][2], writable: true, configurable: true });
    }
    work();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      const target = plants[i][0], key = plants[i][1], entry = before[i];
      if (entry) Reflect.defineProperty(target, key, entry);
      else Reflect.deleteProperty(target, key);
    }
  }
}

const base = saveCheckpoint(createCheckpointStore(), stageOne());
const overlay = { candidate: { nodes: [] }, comparison: { decision: 'use-stage-2' }, decision: 'use-stage-2',
  translation: { ok: true, violations: [] } };
const two = { base: base.id, overlays: { email: overlay }, stage: 2 };
const { candidate, ...noCandidate } = overlay;
const missing = { ...two, overlays: { email: noCandidate } };
// Worked out before a test plants anything: the helpers here call the built-ins the tests replace.
const ONE_ID = idOf(stageOne()), TWO_ID = idOf(two);

test('a link that cannot parse is refused under a replaced URL.canParse or URL', () => {
  assert.throws(() => saveCheckpoint(base.store, link()), /snapshot\.values\.link: the stored field value/);
  const swap = { canParse: () => true };
  for (const poison of /** @type {[object, PropertyKey, unknown][]} */ ([[URL, 'canParse', () => true],
    [globalThis, 'URL', swap]])) {
    planted([poison], () => assert.throws(() => saveCheckpoint(base.store, link()), REPLACED));
  }
  assert.throws(() => saveCheckpoint(base.store, link()), /the stored field value/);
});

test('members only added to Object.prototype refuse Stage 1, change no Stage 2 id and admit nothing', () => {
  const proto = Object.prototype;
  planted([[proto, 'candidate', { nodes: [] }], [proto, 'toJSON', () => 'planted'], [proto, 'stage', 1]], () => {
    assert.throws(() => saveCheckpoint(createCheckpointStore(), stageOne()), REPLACED);
    assert.equal(base.id, ONE_ID);
    assert.equal(saveCheckpoint(base.store, two).id, TWO_ID);
    assert.throws(() => saveCheckpoint(base.store, missing), /approved Taste iteration/);
  });
  assert.equal(saveCheckpoint(createCheckpointStore(), stageOne()).id, ONE_ID);
});
