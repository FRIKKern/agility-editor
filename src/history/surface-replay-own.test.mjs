// The replay reads writes, edits and rollback states as their own data: a key one lacks is absent even when
// Object.prototype holds it, no getter runs, and a proxy whose trap throws is refused or reported, never thrown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as replay from './surface-replay.js';

// These inputs break the types on purpose, so each call takes anything.
const { createSurfaceReplay, verifyTasteRollback } = /** @type {any} */ (replay);

/** @returns {any} */
const source = () => ({
  sections: [{ id: 'main', type: 'section', blocks: [{ id: 'lead', type: 'heading', heading: 'Title' }] }],
  doc: { title: 'First' }, schema: { type: 'page', fields: [{ name: 'title', type: 'string' }] },
});
/** @returns {any} */
const state = () => ({ canonical: source(), taste: { web: null, email: null, tui: null } });
const web = { kind: 'taste', surface: 'web', taste: { tone: 'warm' } };
const refused = { name: 'HistoryError' };
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const throwing = () => new Proxy({}, {
  get() { throw undefined; }, ownKeys() { throw undefined; }, getOwnPropertyDescriptor() { throw undefined; },
  getPrototypeOf() { throw undefined; },
});
/** Run `fn` with `key` set on Object.prototype, and always take it off again. */
function polluted(key, value, fn) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    delete Object.prototype[key];
  }
}
const paths = (result) => result.findings.map((finding) => finding.path);

test('a write takes no fence, actor or label from Object.prototype', () => {
  const entry = polluted('actor', 'mallory', () => polluted('label', 'forged', () =>
    createSurfaceReplay('start', source()).record(web, { ifRev: 'start', rev: 'one' }).entry));
  assert.equal(entry.actor, 'person');
  assert.equal(entry.label, 'Edit');
  polluted('ifRev', 'start', () => polluted('rev', 'one', () => {
    const timeline = createSurfaceReplay('start', source());
    assert.throws(() => timeline.record(web, {}), /stale revision/);
    assert.throws(() => timeline.undo(Object.create(null)), /stale revision/);
  }));
});

test('a write is read once by its own data: no getter runs and a hostile proxy is refused', () => {
  let reads = 0;
  const write = { ifRev: 'start', rev: 'one', get actor() { reads++; return 'agent'; } };
  assert.equal(createSurfaceReplay('start', source()).record(web, write).entry.actor, 'person');
  assert.equal(reads, 0);
  for (const hostile of [revoked(), throwing()]) {
    const timeline = createSurfaceReplay('start', source());
    assert.throws(() => timeline.record(web, hostile), refused);
    assert.throws(() => timeline.undo(hostile), refused);
    assert.throws(() => timeline.rollbackTaste('web', 'start', hostile), refused);
  }
});

test('a proxy whose trap throws is refused as data with a HistoryError, never the trap\'s throw', () => {
  for (const hostile of [revoked(), throwing()]) {
    assert.throws(() => createSurfaceReplay('start', hostile), refused);
    const timeline = createSurfaceReplay('start', source());
    assert.throws(() => timeline.record(hostile, { ifRev: 'start', rev: 'one' }), refused);
    assert.throws(() => timeline.record([web, hostile], { ifRev: 'start', rev: 'one' }), refused);
    assert.equal(timeline.replay().rev, 'start');
  }
});

test('an edit and canonical data take no kind, sections, id or binding from Object.prototype', () => {
  const timeline = createSurfaceReplay('start', source());
  polluted('kind', 'taste', () => assert.throws(() =>
    timeline.record({ surface: 'web', taste: {}, note: 1 }, { ifRev: 'start', rev: 'one' }), refused));
  const { sections, ...rest } = source();
  polluted('sections', sections, () => assert.throws(() =>
    createSurfaceReplay('start', { ...rest, extra: 1 }), refused));
  polluted('id', 'ghost', () => assert.throws(() =>
    createSurfaceReplay('start', { ...source(), sections: [{ blocks: [] }] }), refused));
  const next = source();
  next.doc.title = 'Second';
  const after = polluted('binding', { field: 'title' }, () =>
    timeline.record({ kind: 'canonical', canonical: next }, { ifRev: 'start', rev: 'two' }));
  assert.deepEqual(after.invalidated, { surfaces: ['web', 'email', 'tui'], bindings: [] });
});

test('verifyTasteRollback never takes an inherited key, a hole or an accessor as kept data', () => {
  const before = state(), after = state();
  delete before.taste.email;
  after.taste.email = { tone: 'cool' };
  delete before.canonical.doc;
  assert.deepEqual(polluted('email', { tone: 'cool' }, () => polluted('doc', source().doc, () =>
    paths(verifyTasteRollback(before, after, 'web')))), ['canonical.doc', 'taste.email']);
  const holed = state(), filled = state();
  holed.canonical.sections = [, holed.canonical.sections[0]];
  filled.canonical.sections = [filled.canonical.sections[0], filled.canonical.sections[0]];
  Array.prototype[0] = filled.canonical.sections[0];
  try {
    assert.deepEqual(paths(verifyTasteRollback(holed, filled, 'web')), ['canonical.sections']);
  } finally {
    delete Array.prototype[0];
    Array.prototype.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
  let reads = 0;
  const lazy = state();
  Object.defineProperty(lazy.taste, 'tui', { enumerable: true, get() { reads++; return null; } });
  assert.deepEqual(paths(verifyTasteRollback(lazy, state(), 'web')), ['taste.tui']);
  assert.equal(reads, 0);
});

test('verifyTasteRollback reports a hostile proxy as changed data and never throws', () => {
  const all = ['canonical.sections', 'canonical.doc', 'canonical.schema', 'taste.email', 'taste.tui'];
  for (const hostile of [revoked(), throwing()]) {
    assert.deepEqual(paths(verifyTasteRollback(hostile, state(), 'web')), all);
    assert.deepEqual(paths(verifyTasteRollback(state(), hostile, 'web')), all);
    const inner = state();
    inner.taste.email = hostile;
    inner.canonical.doc = hostile;
    assert.deepEqual(paths(verifyTasteRollback(inner, state(), 'web')), ['canonical.doc', 'taste.email']);
  }
});

test('a list proxy is compared by its own length and the own items below it, never through get', () => {
  const keys = ['length', '-1', '1.5', '4294967295', '0'];
  const spoof = (length) => new Proxy([], {
    get(target, key) {
      if (key === 'length') return length;
      throw new Error('get must not run');
    },
    ownKeys: () => keys,
    getOwnPropertyDescriptor: (target, key) => key === 'length' ? Reflect.getOwnPropertyDescriptor(target, key)
      : { value: 'stray', enumerable: true, configurable: true, writable: true },
  });
  for (const length of [4294967295, { [Symbol.toPrimitive]() { throw new Error('coerced'); } }]) {
    const before = state(), after = state();
    before.canonical.sections = spoof(length);
    after.canonical.sections = [];
    assert.deepEqual(verifyTasteRollback(before, after, 'web'), { ok: true, findings: [] });
  }
  const bare = { canonical: Object.create(null), taste: Object.create(null) };
  Object.assign(bare.canonical, source());
  Object.assign(bare.taste, state().taste);
  assert.deepEqual(verifyTasteRollback(bare, state(), 'web'), { ok: true, findings: [] });
});

test('verifyTasteRollback fails closed when a part is missing or unreadable on both sides', () => {
  const all = ['canonical.sections', 'canonical.doc', 'canonical.schema', 'taste.email', 'taste.tui'];
  assert.deepEqual(paths(verifyTasteRollback(revoked(), revoked(), 'web')), all);
  assert.deepEqual(paths(verifyTasteRollback(throwing(), throwing(), 'web')), all);
  assert.deepEqual(paths(verifyTasteRollback(undefined, undefined, 'web')), all);
  assert.deepEqual(paths(verifyTasteRollback({}, Object.create(null), 'web')), all);
  let reads = 0;
  const hidden = (canonical) => {
    const { taste } = state();
    return canonical ? { canonical: revoked(), taste }
      : Object.defineProperty({ taste }, 'canonical', { enumerable: true, get() { reads++; return source(); } });
  };
  for (const canonical of [true, false]) {
    const result = verifyTasteRollback(hidden(canonical), hidden(canonical), 'web');
    assert.deepEqual(paths(result), all.slice(0, 3));
    assert.equal(result.ok, false);
  }
  assert.equal(reads, 0);
  assert.deepEqual(verifyTasteRollback(state(), state(), 'web'), { ok: true, findings: [] });
});

test('a nested own accessor is never data: it differs from a missing key or a hole, and never runs', () => {
  let reads = 0;
  const before = state(), after = state();
  before.taste.email = { tone: 'warm', get x() { reads++; return 'cool'; } };
  after.taste.email = { tone: 'warm' };
  const holed = [, source().sections[0]];
  before.canonical.sections = Object.defineProperty([, source().sections[0]], 0,
    { enumerable: true, get() { reads++; return holed[1]; } });
  after.canonical.sections = holed;
  assert.deepEqual(paths(verifyTasteRollback(before, after, 'web')), ['canonical.sections', 'taste.email']);
  assert.deepEqual(paths(verifyTasteRollback(after, before, 'web')), ['canonical.sections', 'taste.email']);
  assert.equal(reads, 0);
});

test('one unreadable or accessor-bearing value passed on both sides is still not kept data', () => {
  const all = ['canonical.sections', 'canonical.doc', 'canonical.schema', 'taste.email', 'taste.tui'];
  const gone = revoked();
  assert.deepEqual(paths(verifyTasteRollback(gone, gone, 'web')), all);
  let reads = 0;
  const shared = state();
  shared.taste.email = { tone: 'warm', get x() { reads++; return 'cool'; } };
  shared.taste.tui = revoked();
  shared.canonical.sections = Object.defineProperty([source().sections[0]], 0,
    { enumerable: true, get() { reads++; return source().sections[0]; } });
  assert.deepEqual(paths(verifyTasteRollback(shared, shared, 'web')),
    ['canonical.sections', 'taste.email', 'taste.tui']);
  assert.equal(reads, 0);
  const kept = state();
  assert.deepEqual(verifyTasteRollback(kept, kept, 'web'), { ok: true, findings: [] });
});
