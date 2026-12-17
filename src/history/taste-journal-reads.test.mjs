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

/** Runs `check` with `Object.prototype[key]` set to `value`, and always removes it again.
 * @param {Record<string, unknown>} values @param {() => void} check */
function polluted(values, check) {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  }
  try { check(); } finally {
    for (const key of Object.keys(values)) delete (/** @type {any} */ (Object.prototype))[key];
  }
  for (const key of Object.keys(values)) assert.equal(Object.hasOwn(Object.prototype, key), false);
}

const approved = { decision: 'use-stage-2' };
test('an inherited decision never approves a comparison that made none', () => polluted(approved, () => {
  const journal = start();
  refuses(() => recordTasteIteration(journal, review(journal, { comparison: { note: 'no decision' } })), 'review');
}));

const passed = { ok: true, violations: [] };
test('an inherited verdict never passes a translation that gave none', () => polluted(passed, () => {
  const journal = start();
  refuses(() => recordTasteIteration(journal, review(journal, { translation: { note: 'no verdict' } })), 'review');
}));

test('an inherited candidate or checkpoint is no candidate or checkpoint', () => {
  polluted({ candidate: { stage: 'polluted' } }, () => {
    const journal = start();
    const { candidate, ...rest } = review(journal);
    assert.equal(candidate.stage, 2);
    refuses(() => recordTasteIteration(journal, rest), 'data');
    assert.equal(currentTaste(journal).stage, 1);
  });
  polluted({ checkpoint: { stage: 'polluted' } }, () => {
    refuses(() => createTasteJournal(/** @type {any} */ ({ sourceRev: 'rev-7', surface: 'mail' })), 'data');
  });
});

test('hostile or revoked data is a data refusal, never another throw', () => {
  const journal = start();
  for (const bad of [revoked(), throwing()]) {
    for (const key of ['candidate', 'translation', 'comparison']) {
      refuses(() => recordTasteIteration(journal, review(journal, { [key]: bad })), 'data');
    }
    refuses(() => createTasteJournal({ sourceRev: 'rev-7', surface: 'mail', checkpoint: bad }), 'data');
  }
});

test('options or a review that cannot be read are refused, never thrown past the journal', () => {
  const journal = start();
  for (const bad of [null, revoked(), throwing()]) {
    refuses(() => createTasteJournal(bad), 'scope');
    refuses(() => recordTasteIteration(journal, bad), 'stale');
  }
});

test('a record is counted as it is copied, so one that empties itself is never stored empty', () => {
  let calls = 0;
  const fading = () => new Proxy({}, {
    ownKeys: () => (calls++ ? [] : ['stage']),
    getOwnPropertyDescriptor: () => ({ value: 2, enumerable: true, writable: true, configurable: true }),
  });
  const journal = start();
  const next = recordTasteIteration(journal, review(journal, { candidate: fading() }));
  assert.deepEqual(currentTaste(next).ir, { stage: 2 });
  calls = 0;
  const fresh = createTasteJournal({ sourceRev: 'rev-7', surface: 'mail', checkpoint: fading() });
  assert.deepEqual(fresh.checkpoint, { stage: 2 });
});

test('a trap that throws undefined is a data refusal, never a raw throw', () => {
  const quiet = () => new Proxy({}, { getPrototypeOf() { throw undefined; } });
  const silent = () => new Proxy({}, { ownKeys() { throw undefined; } });
  const journal = start();
  for (const bad of [quiet(), silent()]) {
    refuses(() => recordTasteIteration(journal, review(journal, { candidate: bad })), 'data');
    refuses(() => createTasteJournal({ sourceRev: 'rev-7', surface: 'mail', checkpoint: bad }), 'data');
  }
});
