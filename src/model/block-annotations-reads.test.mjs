// Review input is read as own data, once per call: no prototype, getter, hole or trap supplies a field, a revoked
// proxy is refused with the review's own message, and no built-in a page replaces decides a review.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBlockAnnotation, decideProposalThread, normalizeBlockAnnotation, reviewBlockAnnotations,
} from './block-annotations.js';

const human = () => ({ id: 'reviewer-1', name: 'Draft reviewer', kind: 'human' });
const agent = () => ({ id: 'agent-1', name: 'Draft agent', kind: 'agent' });
const anchor = () => ({ docId: 'story', rev: 'rev-z', surface: 'mail',
  target: { blockId: 'intro', slot: 'body', fieldPath: 'story.title' } });
const draft = () => ({ id: 'review-1', kind: 'proposal', text: 'Check the title.', anchor: anchor(), author: agent() });
const intro = () => ({ id: 'intro', type: 'paragraph', slots: { body: '' }, binding: { field: 'story.title' } });
const snapshot = () => ({ docId: 'story', rev: 'rev-z', surface: 'email', blocks: [intro()],
  schema: { fields: [{ name: 'story.title' }] } });
/** @typedef {ReturnType<typeof reviewBlockAnnotations>} Report */
const asReport = (/** @type {unknown} */ value) => /** @type {Report} */ (value);
/** Takes input its types refuse. @param {unknown} list @param {unknown} snap */
const review = (list, snap) => reviewBlockAnnotations(/** @type {unknown[]} */ (list),
  /** @type {Parameters<typeof reviewBlockAnnotations>[1]} */ (snap));
const statusOf = (/** @type {unknown} */ value) => /** @type {{ status: string }} */ (value).status;
/** @param {unknown} report */
const ids = (report) => {
  const { blockers, informational, closed } = asReport(report);
  /** Indexed: no Array member runs. @param {readonly { annotation: { id: string } }[]} list */
  const of = (list) => {
    /** @type {string[]} */ const out = [];
    for (let i = 0; i < list.length; i++) {
      Object.defineProperty(out, i, { value: list[i].annotation.id, enumerable: true });
    }
    return out;
  };
  return { blockers: of(blockers), informational: of(informational), closed: of(closed) };
};
const BLOCKED = { blockers: ['review-1'], informational: [], closed: [] };

/** What `run` returned or threw, so assertions run after clean-up. @param {() => unknown} run */
const outcome = (run) => {
  try {
    return { value: run() };
  } catch (error) {
    return { error };
  }
};
/** A refusal's message; a raw TypeError from a trap says something else. @param {{ error?: unknown }} got */
const refusal = (got) => got.error instanceof TypeError ? got.error.message : `not refused: ${String(got.error)}`;

/** Runs `run` with `key` planted on `proto`; all is put back in finally.
 * @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => unknown} run */
function planted(proto, key, entry, run) {
  const length = Array.prototype.length, had = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, configurable: true,
    enumerable: false, ...entry }));
  try {
    return outcome(run);
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, ...had }));
    Array.prototype.length = length;
  }
}
/** @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => unknown} run */
const polluted = (proto, key, value, run) => planted(proto, key, { value, writable: true }, run);

const revoked = (/** @type {object} */ target) => {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
};
const trap = () => { throw new Error('trap'); };
const throwing = (/** @type {object} */ target) =>
  new Proxy(target, { get: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap });

test('Object.prototype supplies no snapshot part', () => {
  const { schema, ...bare } = snapshot();
  const got = polluted(Object.prototype, 'schema', { fields: [] }, () => review([draft()], bare));
  assert.equal(got.error, undefined);
  assert.deepEqual(asReport(got.value).blockers[0].location, { state: 'current' }, 'no inherited schema');
  const { docId, ...nameless } = bare;
  const named = polluted(Object.prototype, 'docId', docId, () => review([draft()], nameless));
  assert.equal(refusal(named), 'Document ID needs nonempty text');
  const slot = polluted(Object.prototype, 'body', '',
    () => review([draft()], { ...bare, blocks: [{ ...intro(), slots: {} }] }));
  assert.deepEqual(asReport(slot.value).blockers[0].location, { state: 'orphaned', reason: 'slot-missing' });
  assert.equal(schema.fields.length, 1);
});

test('a hole is refused and Array.prototype fills none of it', () => {
  const holey = [, draft()];
  const got = polluted(Array.prototype, 0, draft(), () => review(holey, snapshot()));
  assert.equal(refusal(got), 'Review annotations need a list');
  const blocks = polluted(Array.prototype, 0, intro(),
    () => review([draft()], { ...snapshot(), blocks: [, intro()] }));
  assert.equal(refusal(blocks), 'A review snapshot needs a block list');
  const refs = polluted(Array.prototype, 0, 'story.title', () => review([draft()],
    { ...snapshot(), blocks: [{ ...intro(), binding: undefined, boundFieldRefs: [, 'other'] }] }));
  assert.deepEqual(asReport(refs.value).blockers[0].location, { state: 'orphaned', reason: 'field-missing' });
});

test('results are defined, so no Array.prototype setter runs', () => {
  let sets = 0;
  const entry = { get() { return undefined; }, set() { sets++; } };
  const got = planted(Array.prototype, 0, entry, () => ids(review([draft()], snapshot())));
  assert.deepEqual(got.value, BLOCKED);
  assert.equal(sets, 0, 'no setter ran');
});

test('no getter runs and a getter supplies nothing', () => {
  let runs = 0;
  const current = { ...snapshot(), get docId() { runs++; return 'story'; } };
  assert.equal(refusal(outcome(() => review([draft()], current))), 'Document ID needs nonempty text');
  const author = { ...agent(), get id() { runs++; return 'agent-1'; } };
  assert.equal(refusal(outcome(() => createBlockAnnotation({ ...draft(), author }))), 'Author ID needs nonempty text');
  const list = [draft()];
  Object.defineProperty(list, 0, { get() { runs++; return draft(); }, enumerable: true });
  assert.equal(refusal(outcome(() => review(list, snapshot()))), 'Review annotations need a list');
  assert.equal(runs, 0, 'no getter ran');
});

test('each prototype, key list, length and field is read once per call', () => {
  /** @type {Map<string, number>} */ const reads = new Map();
  let gets = 0;
  const count = (/** @type {string} */ key) => reads.set(key, (reads.get(key) ?? 0) + 1);
  /** @param {string} name @param {object} target */
  const counted = (name, target) => new Proxy(target, {
    get(t, key, receiver) { gets++; return Reflect.get(t, key, receiver); },
    getPrototypeOf(t) { count(`${name}:proto`); return Reflect.getPrototypeOf(t); },
    ownKeys(t) { count(`${name}:keys`); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) {
      count(`${name}.${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const one = counted('annotation', { ...draft(), author: counted('author', agent()) });
  const list = counted('list', [one, one]);
  const got = outcome(() => ids(review(list, counted('snapshot', snapshot()))));
  assert.deepEqual(got.value, { blockers: ['review-1', 'review-1'], informational: [], closed: [] });
  assert.equal(gets, 0, 'nothing is read through get');
  for (const [key, n] of reads) assert.equal(n, 1, `${key} is read once`);
  for (const key of ['list.length', 'list:proto', 'annotation:proto', 'annotation.kind', 'author.kind',
    'snapshot.schema']) assert.equal(reads.get(key), 1, `${key} is read`);
  reads.clear();
  const opened = outcome(() => createBlockAnnotation(counted('annotation', draft())));
  assert.equal(statusOf(opened.value), 'open');
  for (const [key, n] of reads) assert.equal(n, 1, `${key} is read once on create`);
});

test('a field that changes on every read is still read once', () => {
  let reads = 0;
  const flipping = new Proxy({ ...draft(), status: undefined }, {
    getOwnPropertyDescriptor(target, key) {
      if (key !== 'status') return Reflect.getOwnPropertyDescriptor(target, key);
      reads++;
      return { value: reads === 1 ? undefined : 'approved', writable: true, enumerable: true, configurable: true };
    },
  });
  assert.equal(statusOf(outcome(() => createBlockAnnotation(flipping)).value), 'open');
  assert.equal(reads, 1);
});

test('a revoked or throwing proxy is refused with the review’s own message', () => {
  for (const hostile of [revoked, throwing]) {
    const cases = /** @type {[() => unknown, string][]} */ ([
      [() => review([draft()], hostile({})), 'Document ID needs nonempty text'],
      [() => review(hostile([]), snapshot()), 'Review annotations need a list'],
      [() => review([draft()], { ...snapshot(), blocks: hostile([]) }),
        'A review snapshot needs a block list'],
      [() => review([draft()], { ...snapshot(), schema: hostile({}) }),
        'A review schema needs a field list'],
      [() => review([draft()], { ...snapshot(), blocks: [{ ...intro(), blocks: hostile([]) }] }),
        'Review blocks need readable child lists'],
      [() => normalizeBlockAnnotation(hostile({})), 'Annotation ID needs nonempty text'],
      [() => createBlockAnnotation({ ...draft(), anchor: hostile({}) }), 'Block ID needs nonempty text'],
      [() => createBlockAnnotation({ ...draft(), author: hostile({}) }), 'Review authors need a human or agent kind'],
      [() => decideProposalThread(draft(), 'approved', hostile({})), 'Review authors need a human or agent kind'],
    ]);
    for (const [run, message] of cases) assert.equal(refusal(outcome(run)), message, `${hostile.name}: ${message}`);
    const binding = outcome(() => review([draft()],
      { ...snapshot(), blocks: [{ ...intro(), binding: hostile({}) }] }));
    assert.deepEqual(asReport(binding.value).blockers[0].location, { state: 'orphaned', reason: 'field-missing' });
  }
});

test('a page that replaces a built-in decides no review', () => {
  const run = () => {
    const report = review([draft(), { ...draft(), id: 'note-1', kind: 'note' }], snapshot());
    const decided = decideProposalThread(draft(), 'approved', human());
    return { ...ids(report), allowed: report.allowed, decided: decided.decidedBy.id, frozen: Object.isFrozen(report) };
  };
  const want = run();
  assert.deepEqual(want, { blockers: ['review-1'], informational: ['note-1'], closed: [], allowed: false,
    decided: 'reviewer-1', frozen: true });
  const broken = () => { throw new Error('replaced'); };
  for (const [owner, key, value] of /** @type {[object, PropertyKey, unknown][]} */ ([
    [Array.prototype, Symbol.iterator, broken], [Array.prototype, 'push', broken], [Array.prototype, 'map', broken],
    [Array.prototype, 'some', () => false], [Array.prototype, 'includes', () => false],
    [Array.prototype, 'join', () => 'story.__proto__'], [String.prototype, 'trim', () => ''],
    [Map.prototype, 'has', () => true], [Map.prototype, 'get', () => undefined], [Map.prototype, 'set', broken],
    [Set.prototype, 'has', () => false], [Set.prototype, 'add', broken], [Array, 'isArray', () => false],
    [Object, 'freeze', (/** @type {unknown} */ v) => v], [Object, 'getOwnPropertyDescriptor', broken],
    [Object, 'hasOwn', () => false], [Object, 'getPrototypeOf', broken], [Reflect, 'ownKeys', broken],
  ])) {
    const got = polluted(owner, key, value, run);
    assert.deepEqual(got.value, want, `replacing ${String(key)} changes nothing (${String(got.error)})`);
  }
  const saved = globalThis.TypeError;
  globalThis.TypeError = /** @type {TypeErrorConstructor} */ (/** @type {unknown} */ (class Fake extends Error {}));
  let got;
  try {
    got = outcome(() => createBlockAnnotation({ ...draft(), id: ' ' }));
  } finally {
    globalThis.TypeError = saved;
  }
  assert.equal(refusal(got), 'Annotation ID needs nonempty text', 'a replaced TypeError is not the refusal');
});
