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
const paths = (result) => result.findings.map((finding) => finding.path);

test('a proxy whose trap throws is refused as data with a HistoryError, never the trap\'s throw', () => {
  for (const hostile of [revoked(), throwing()]) {
    assert.throws(() => createSurfaceReplay('start', hostile), refused);
    const timeline = createSurfaceReplay('start', source());
    assert.throws(() => timeline.record(hostile, { ifRev: 'start', rev: 'one' }), refused);
    assert.throws(() => timeline.record([web, hostile], { ifRev: 'start', rev: 'one' }), refused);
    assert.equal(timeline.replay().rev, 'start');
  }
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
