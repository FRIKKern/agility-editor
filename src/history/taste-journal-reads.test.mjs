// The journal reads its options, its review and the verdicts in it from their own data, never from Object.prototype,
// and a hostile or revoked proxy anywhere in them is a TasteJournalError, never another throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTasteJournal, currentTaste, recordTasteIteration, TasteJournalError } from './taste-journal.js';

const start = () => createTasteJournal({ sourceRev: 'rev-7', surface: 'mail', checkpoint: { stage: 1 } });
/** @param {any} [overrides] */
const review = (journal = start(), overrides = {}) => ({ basedOn: journal.head, id: 'one', candidate: { stage: 2 },
  translation: { ok: true, violations: [] }, comparison: { decision: 'use-stage-2' }, ...overrides });
/** @param {() => unknown} run @param {string} code */
const refuses = (run, code) => assert.throws(run, (/** @type {any} */ error) =>
  error instanceof TasteJournalError && error.code === code);
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const trap = () => { throw new Error('trap'); };
/** @returns {any} */
const throwing = () => new Proxy({}, { getPrototypeOf: () => Object.prototype, ownKeys: trap,
  getOwnPropertyDescriptor: trap, get: trap });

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

const approved = { decision: 'use-stage-2' };
test('an inherited decision never approves a comparison that made none', () => polluted(approved, () => {
  const journal = start();
  refuses(() => recordTasteIteration(journal, review(journal, { comparison: { note: 'no decision' } })), 'review');
}));

test('hostile or revoked data is a data refusal, never another throw', () => {
  const journal = start();
  for (const bad of [revoked(), throwing()]) {
    for (const key of ['candidate', 'translation', 'comparison']) {
      refuses(() => recordTasteIteration(journal, review(journal, { [key]: bad })), 'data');
    }
    refuses(() => createTasteJournal({ sourceRev: 'rev-7', surface: 'mail', checkpoint: bad }), 'data');
  }
});

const iteration = Object.freeze({ kind: 'iteration', id: 'lure', candidate: { stage: 'lure' } });
/** @param {any} journal */
const stage = (journal) => currentTaste(journal).stage;

test('the current taste reads its journal and entry as own data, never from a prototype', () => {
  const entries = [iteration];
  polluted({ active: 0 }, () => assert.equal(stage({ checkpoint: { stage: 1 }, entries }), 1));
  polluted({ entries }, () => assert.equal(stage({ checkpoint: { stage: 1 }, active: 0 }), 1));
  polluted({ kind: 'iteration' }, () => assert.equal(stage({ entries: [{ id: 'x' }], active: 0 }), 1));
  polluted({ 0: iteration }, () => assert.equal(stage({ entries: [], active: 0 }), 1), Array.prototype);
  const getter = { entries, get active() { throw new Error('getter ran'); } };
  assert.equal(stage(getter), 1);
});

test('a hostile journal or index is Stage 1, never a throw', () => {
  const poison = { [Symbol.toPrimitive]: trap, valueOf: trap, toString: trap };
  assert.equal(stage({ entries: [iteration], active: poison }), 1);
  for (const bad of [revoked(), throwing()]) {
    assert.deepEqual(currentTaste(bad), { stage: 1, id: null, ir: undefined });
    assert.equal(stage({ entries: bad, active: 0 }), 1);
  }
});
