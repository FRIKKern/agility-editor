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
