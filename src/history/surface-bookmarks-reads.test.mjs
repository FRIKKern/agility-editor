// A bookmark reads its input, its checkpoint journals and its registry as own data: a key the caller left out never
// comes from Object.prototype or Array.prototype, and a getter, a proxy trap or a forged registry is a HistoryError,
// never another throw and never a pin. A getter counts each run in `calls`, so a caught throw cannot hide that it ran.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HistoryError } from './stack.js';
import {
  addBookmark, compareBookmarks, createBookmarkRegistry, listBookmarks, protectedCheckpointIds,
} from './surface-bookmarks.js';
import { createTasteJournal, recordTasteIteration } from './taste-journal.js';

/** Runs `check` with `target[key]` set to `value` (Object.prototype unless named), and always removes it again,
 * with Array.prototype's length. @param {Record<string, unknown>} values @param {() => void} check
 * @param {object} [target] */
function polluted(values, check, target = Object.prototype) {
  const length = Array.isArray(target) ? target.length : undefined;
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  }
  try { check(); } finally {
    for (const key of Object.keys(values)) delete (/** @type {any} */ (target))[key];
    if (length !== undefined) (/** @type {any[]} */ (target)).length = length;
  }
  for (const key of Object.keys(values)) assert.equal(Object.hasOwn(target, key), false);
  if (length !== undefined) assert.equal((/** @type {any[]} */ (target)).length, length);
}

const at = { id: 'rev-a', sequence: 4 };
const fail = () => assert.fail('caller code ran');
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** @returns {any} */
const throwing = () =>
  new Proxy({}, { getPrototypeOf: fail, ownKeys: fail, getOwnPropertyDescriptor: fail, get: fail });
/** @param {RegExp} pattern @returns {(error: unknown) => boolean} */
const refused = (pattern) => (error) => error instanceof HistoryError && pattern.test(error.message);

function catalog() {
  const mail = createTasteJournal({ sourceRev: at.id, surface: 'mail', checkpoint: { blocks: [] } });
  const reviewed = recordTasteIteration(mail, { basedOn: mail.head, id: 'stage-two', candidate: { blocks: [1] },
    translation: { ok: true, violations: [] }, comparison: { decision: 'use-stage-2' } });
  return new Map([['web', createTasteJournal({ sourceRev: at.id, surface: 'web', checkpoint: { blocks: [] } })],
    ['mail', reviewed]]);
}
/** @param {any} input @param {any} [checkpoints] @param {any} [registry] */
const add = (input, checkpoints = catalog(), registry = createBookmarkRegistry()) =>
  addBookmark(registry, input, checkpoints);
/** @param {any} pin */
const bookmark = (pin) => ({ slug: 'trial', revision: at, pins: [pin] });

test('an inherited Stage 2 choice or binding never changes what a pin keeps', () => {
  polluted({ stage2Id: null }, () => {
    const [pin] = listBookmarks(add(bookmark({ surface: 'email', checkpointId: 'mail' })))[0].pins;
    assert.deepEqual(pin.candidates, { stage1Id: 'mail', stage2Id: 'stage-two' });
  });
  const lure = { 'story.title': 'lure' };
  polluted({ bindings: lure }, () => {
    const [pin] = listBookmarks(add(bookmark({ surface: 'web', checkpointId: 'web' })))[0].pins;
    assert.deepEqual(pin.bindings, {});
    assert.equal(Object.isFrozen(lure), false);
  });
});

test('an inherited slug, sequence or pin list never completes a bookmark', () => {
  const pins = [{ surface: 'web', checkpointId: 'web' }];
  polluted({ slug: 'lure' }, () => assert.throws(() => add({ revision: at, pins }), refused(/lowercase slug/)));
  polluted({ sequence: 4 }, () => assert.throws(() => add({ slug: 'trial', revision: { id: at.id }, pins }),
    refused(/nonnegative sequence/)));
  polluted({ pins }, () => assert.throws(() => add({ slug: 'trial', revision: at }), refused(/surface pin/)));
});

test('a journal is read as own data: no inherited head, checkpoint or iteration counts', () => {
  const head = { sourceRev: at.id, surface: 'web' };
  const checkpoints = (/** @type {any} */ journal) => new Map([['forged', journal]]);
  const pin = { surface: 'web', checkpointId: 'forged' };
  polluted({ checkpoint: { blocks: [] } }, () => assert.throws(() =>
    add(bookmark(pin), checkpoints({ head, entries: [] })), refused(/missing Stage 1 checkpoint/)));
  polluted(head, () => assert.throws(() =>
    add(bookmark(pin), checkpoints({ head: {}, checkpoint: { blocks: [] }, entries: [] })),
  refused(/missing Stage 1 checkpoint/)));
  const journal = { head, checkpoint: { blocks: [] }, entries: [{ id: 'lure' }], active: null };
  polluted({ kind: 'iteration' }, () => assert.throws(() =>
    add(bookmark({ ...pin, stage2Id: 'lure' }), checkpoints(journal)), refused(/unknown Stage 2 candidate/)));
  const holed = { ...journal, entries: [,] };
  polluted({ 0: { kind: 'iteration', id: 'lure' } }, () => assert.throws(() =>
    add(bookmark({ ...pin, stage2Id: 'lure' }), checkpoints(holed)), refused(/missing Stage 1 checkpoint/)),
  Array.prototype);
});

test('a hostile journal, checkpoint map or input is a HistoryError, and no getter or trap runs', () => {
  const pin = { surface: 'web', checkpointId: 'web' };
  let calls = 0;
  const getter = { get head() { calls++; return fail(); }, checkpoint: { blocks: [] }, entries: [] };
  const spoofed = new Proxy([], { get: (target, key) => key === 'length' ? { [Symbol.toPrimitive]: fail } : target });
  const lengthy = { head: { sourceRev: at.id, surface: 'web' }, checkpoint: { blocks: [] }, entries: spoofed };
  for (const journal of [revoked(), throwing(), getter]) {
    assert.throws(() => add(bookmark(pin), new Map([['web', journal]])), refused(/missing Stage 1 checkpoint/));
  }
  assert.throws(() => add(bookmark({ ...pin, stage2Id: 'x' }), new Map([['web', lengthy]])),
    refused(/unknown Stage 2 candidate/));
  for (const checkpoints of [revoked(), throwing(), { get: () => catalog().get('web') }]) {
    assert.throws(() => add(bookmark(pin), checkpoints), refused(/missing Stage 1 checkpoint/));
  }
  for (const input of [revoked(), throwing()]) {
    assert.throws(() => add(input), refused(/cannot be read as JSON data/));
  }
  assert.equal(calls, 0, 'the journal getter ran');
});

test('a journal is read once: a proxy that answers again later never picks the Stage 2 candidate', () => {
  let reads = 0;
  const later = [{ kind: 'iteration', id: 'lure' }];
  const target = { head: { sourceRev: at.id, surface: 'web' }, checkpoint: { blocks: [] }, entries: [], active: null };
  const journal = new Proxy(target, { getOwnPropertyDescriptor(object, key) {
    const entry = Reflect.getOwnPropertyDescriptor(object, key);
    if (key === 'entries' && reads++) return { ...entry, value: later };
    return key === 'active' && reads > 1 ? { ...entry, value: 0 } : entry;
  } });
  const [pin] = listBookmarks(add(bookmark({ surface: 'web', checkpointId: 'web' }), new Map([['web', journal]])))[0]
    .pins;
  assert.deepEqual(pin.candidates, { stage1Id: 'web', stage2Id: null });
  assert.equal(reads, 1);
});

test('a sparse journal, or one with a key past its length, is no checkpoint, even for a named candidate', () => {
  const iteration = { kind: 'iteration', id: 'stage-two' };
  const head = { sourceRev: at.id, surface: 'web' };
  const past = new Proxy([iteration], { ownKeys: () => ['0', '5', 'length'],
    getOwnPropertyDescriptor: (object, key) => key === '5'
      ? { value: iteration, enumerable: true, writable: true, configurable: true }
      : Reflect.getOwnPropertyDescriptor(object, key) });
  for (const entries of [[iteration, ,], [, iteration], past]) {
    const journal = { head, checkpoint: { blocks: [] }, entries, active: 0 };
    for (const pin of [{ stage2Id: 'stage-two' }, {}]) {
      assert.throws(() => add(bookmark({ ...pin, surface: 'web', checkpointId: 'web' }),
        new Map([['web', journal]])), refused(/missing Stage 1 checkpoint/));
    }
  }
});

test('only a registry made here is read: a forged, proxied or inherited one is refused', () => {
  const pin = { surface: 'web', checkpointId: 'web' };
  const forged = { bookmarks: [{ slug: 'lure', revision: at, pins: [{ candidates: { stage1Id: 'lure' } }] }] };
  for (const registry of [forged, Object.create(null), revoked(), throwing()]) {
    assert.throws(() => add(bookmark(pin), catalog(), registry), refused(/expected a bookmark registry/));
    assert.throws(() => listBookmarks(registry), refused(/expected a bookmark registry/));
    assert.throws(() => protectedCheckpointIds(registry), refused(/expected a bookmark registry/));
  }
  polluted({ bookmarks: forged.bookmarks }, () => {
    assert.throws(() => protectedCheckpointIds(/** @type {any} */ ({})), refused(/expected a bookmark registry/));
  });
});

test('binding changes compare own data, so an inherited toJSON never hides a change', () => {
  /** @returns {any} */
  const pin = (/** @type {any} */ bindings) => ({ surface: 'web', checkpointId: 'web', bindings });
  const one = add(bookmark(pin({ 'story.title': { text: 'one' }, 'story.same': { a: [1] } })));
  const both = addBookmark(one, { slug: 'next', revision: at, pins: [pin({ 'story.title': { text: 'two' },
    'story.same': { a: [1] } })] }, catalog());
  polluted({ toJSON: () => 'same' }, () => {
    const [{ bindings }] = compareBookmarks(both, 'next', 'trial').surfaces;
    assert.deepEqual(bindings, { added: [], removed: [], changed: ['story.title'] });
  });
});
