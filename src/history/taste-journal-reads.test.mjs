// The journal reads its options, its review and the verdicts in it from their own data, never from Object.prototype,
// and a hostile or revoked proxy anywhere in them is a TasteJournalError, never another throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTasteJournal, currentTaste, recordTasteIteration, restoreTasteIteration, rollbackTaste, TasteJournalError,
} from './taste-journal.js';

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

test('the active index is a safe integer inside the entries list\'s own length', () => {
  assert.equal(stage({ entries: Object.assign([], { '-1': iteration }), active: -1 }), 1);
  assert.equal(stage({ entries: Object.assign([iteration], { '1.5': iteration }), active: 1.5 }), 1);
  const short = new Proxy([0, 0, 0, iteration], {
    get: (t, k) => (k === 'length' ? 1 : Reflect.get(t, k)),
    getOwnPropertyDescriptor: (t, k) => (k === 'length' ? { value: 1, writable: true, enumerable: false,
      configurable: false } : Reflect.getOwnPropertyDescriptor(t, k)),
  });
  assert.equal(stage({ entries: short, active: 3 }), 1);
  assert.equal(stage({ entries: [iteration], active: 0 }), 2);
  assert.equal(stage({ entries: [iteration], active: 1 }), 1);
  assert.equal(stage({ entries: [iteration], active: '0' }), 1);
});

test('a hostile journal or index is Stage 1, never a throw', () => {
  const poison = { [Symbol.toPrimitive]: trap, valueOf: trap, toString: trap };
  assert.equal(stage({ entries: [iteration], active: poison }), 1);
  for (const bad of [revoked(), throwing()]) {
    assert.deepEqual(currentTaste(bad), { stage: 1, id: null, ir: undefined });
    assert.equal(stage({ entries: bad, active: 0 }), 1);
  }
});

test('restore never takes an inherited entry for an iteration it cannot find', () => {
  const journal = start();
  polluted({ '-1': { kind: 'iteration', decision: 'use-stage-2' } }, () => {
    refuses(() => restoreTasteIteration(journal, 'missing'), 'iteration');
  });
});

test('an entries length that is no safe integer gives no entry, and never throws', () => {
  /** @param {unknown} value */
  const lying = (value) => new Proxy([0, iteration], { getOwnPropertyDescriptor: (t, k) => (k === 'length'
    ? { value, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k)) });
  const poison = { [Symbol.toPrimitive]: trap, valueOf: trap, toString: trap };
  for (const length of [poison, '2', 1.5, -1, 2 ** 53]) assert.equal(stage({ entries: lying(length), active: 1 }), 1);
});

test('restore refuses a failed lookup before it reads an entry', () => {
  const approved = { kind: 'iteration', id: 'x', decision: 'use-stage-2' };
  const journal = { ...start(), entries: Object.assign([], { '-1': approved }) };
  refuses(() => restoreTasteIteration(/** @type {any} */ (journal), 'missing'), 'iteration');
});

test('record, rollback and restore read a journal as own data, and refuse one that is not', () => {
  const { head, checkpoint } = start();
  polluted({ head }, () => {
    const bare = /** @type {any} */ ({ checkpoint, entries: [], active: null });
    refuses(() => recordTasteIteration(bare, review(/** @type {any} */ ({ head }))), 'stale');
  });
  polluted({ active: 0 }, () => {
    refuses(() => rollbackTaste(/** @type {any} */ ({ head, checkpoint, entries: [] })), 'journal');
  });
  polluted({ 0: iteration }, () => {
    refuses(() => rollbackTaste(/** @type {any} */ ({ head, checkpoint, entries: [,], active: 0 })), 'journal');
  }, Array.prototype);
  let reads = 0;
  const entries = new Proxy([], { get: (t, k) => (reads++, k === 'length' ? 1e6 : Reflect.get(t, k)) });
  const spoofed = /** @type {any} */ ({ head, checkpoint, entries, active: null });
  assert.equal(recordTasteIteration(spoofed, review(spoofed)).entries.length, 1);
  assert.ok(reads < 10, `a spoofed length was walked: ${reads} reads`);
  for (const bad of [revoked(), throwing()]) {
    refuses(() => rollbackTaste(bad), 'journal');
    refuses(() => restoreTasteIteration(bad, 'x'), 'journal');
    refuses(() => recordTasteIteration(bad, review()), 'journal');
  }
});
