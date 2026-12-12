import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSurfaceSyncLog, detectStaleSurfaces, recordSurfaceAck } from './surface-sync-log.js';

/** @param {number} rev @param {Record<string, unknown>} [fields] */
const state = (rev, fields = {}) => ({ rev, doc: { fields } });
const start = state(2, { heading: 'Opening' });
const refused = (code, path) => ({ name: 'TypeError', code, path });
const badData = (path) => refused('sync-data', path);
const fieldPath = 'initialState.doc.fields';

test('starts all surfaces at the initial revision', () => {
  const initial = state(0, { heading: 'Opening' });
  const log = createSurfaceSyncLog(initial);
  assert.deepEqual(log, {
    latestKnownRev: 0,
    watermarks: { email: { rev: 0 }, tui: { rev: 0 }, web: { rev: 0 } },
    history: [initial],
  });
  assert.deepEqual(detectStaleSurfaces(log, state(0, { heading: 'Opening' })), []);
});

test('restores earlier watermarks and normalizes mail', () => {
  const oldest = state(0, { heading: 'First' });
  const previous = state(1, { heading: 'Previous' });
  const log = createSurfaceSyncLog(start, {
    history: [oldest, previous],
    watermarks: { web: { rev: 1 }, mail: { rev: 0 } },
  });
  assert.deepEqual(log.watermarks, { email: { rev: 0 }, tui: { rev: 2 }, web: { rev: 1 } });
  const next = recordSurfaceAck(log, { surface: 'mail', rev: 1 });
  assert.deepEqual(next.watermarks, { email: { rev: 1 }, tui: { rev: 2 }, web: { rev: 1 } });
  assert.deepEqual(next.history, [previous, start]);
  assert.deepEqual(log.history, [oldest, previous, start]);
  assert.deepEqual(recordSurfaceAck(next, { surface: 'email', rev: 1 }), next);
});

test('rejects conflicting aliases, unknown surfaces and invalid revisions', () => {
  const log = createSurfaceSyncLog(start);
  assert.throws(() => createSurfaceSyncLog(start, { watermarks: { mail: { rev: 2 }, email: { rev: 2 } } }),
    refused('sync-alias', 'watermarks'));
  for (const surface of ['print', 'EMAIL', 'toString', '', 1, null, {}]) {
    assert.throws(() => recordSurfaceAck(log, { surface, rev: 2 }), refused('sync-surface', 'ack.surface'));
  }
  assert.throws(() => createSurfaceSyncLog(start, { watermarks: { print: { rev: 2 } } }),
    refused('sync-surface', 'watermarks.print'));
  for (const rev of [-1, 2.5, '2', NaN, Infinity, null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => recordSurfaceAck(log, { surface: 'web', rev }), refused('sync-rev', 'ack.rev'));
    assert.throws(() => createSurfaceSyncLog({ rev, doc: start.doc }), refused('sync-rev', 'initialState.rev'));
  }
  assert.throws(() => recordSurfaceAck(log, { surface: 'web', rev: 1 }), refused('sync-regression', 'ack.rev'));
  assert.throws(() => recordSurfaceAck(log, { surface: 'web', rev: 3 }), refused('sync-future', 'ack.rev'));
  assert.throws(() => createSurfaceSyncLog(start, { watermarks: { web: { rev: 3 } } }),
    refused('sync-future', 'watermarks.web.rev'));
  assert.deepEqual(log, createSurfaceSyncLog(start));
});

test('records snapshots and acknowledges each surface independently', () => {
  const log = createSurfaceSyncLog(start);
  const current = state(4, { heading: 'Revision four' });
  const next = recordSurfaceAck(log, { surface: 'web', rev: 4, currentDocState: current });
  assert.equal(next.latestKnownRev, 4);
  assert.deepEqual(next.watermarks, { email: { rev: 2 }, tui: { rev: 2 }, web: { rev: 4 } });
  assert.throws(() => recordSurfaceAck(next, { surface: 'mail', rev: 3 }), refused('sync-unknown-rev', 'ack.rev'));
  assert.throws(() => recordSurfaceAck(next, { surface: 'tui', rev: 6, currentDocState: state(5) }),
    refused('sync-future', 'ack.rev'));
  assert.equal(next.latestKnownRev, 4);
  assert.equal(log.latestKnownRev, 2);
  const later = recordSurfaceAck(next, { surface: 'email', rev: 4, currentDocState: state(5) });
  const tui = recordSurfaceAck(later, { surface: 'tui', rev: 5 });
  assert.deepEqual(tui.history.map(({ rev }) => rev), [4, 5]);
});

test('reports sorted net field deltas relative to each surface watermark', () => {
  const log = createSurfaceSyncLog(state(1, {
    obsolete: null, article: { title: 'Old', count: 3 }, items: ['One'],
  }));
  const middle = state(2, { article: { title: 'Middle', count: 3 }, items: ['One'] });
  const next = recordSurfaceAck(log, { surface: 'tui', rev: 2, currentDocState: middle });
  const current = state(3, {
    items: ['Two', 'One'], article: { count: 3, title: 'New' }, extra: { enabled: false },
  });
  const web = recordSurfaceAck(next, { surface: 'web', rev: 3, currentDocState: current });
  assert.deepEqual(detectStaleSurfaces(web, current), [
    { surface: 'email', ackRev: 1, currentRev: 3, deltas: [
      { field: 'doc.article.title', before: 'Old', after: 'New' },
      { field: 'doc.extra.enabled', after: false },
      { field: 'doc.items', before: ['One'], after: ['Two', 'One'] },
      { field: 'doc.obsolete', before: null },
    ] },
    { surface: 'tui', ackRev: 2, currentRev: 3, deltas: [
      { field: 'doc.article.title', before: 'Middle', after: 'New' },
      { field: 'doc.extra.enabled', after: false },
      { field: 'doc.items', before: ['One'], after: ['Two', 'One'] },
    ] },
  ]);
  assert.deepEqual(detectStaleSurfaces(next, current).map(({ surface }) => surface), ['email', 'tui', 'web']);
  assert.equal(next.latestKnownRev, 2);
  assert.throws(() => recordSurfaceAck(next, { surface: 'web', rev: 3 }), refused('sync-future', 'ack.rev'));
});

test('reports lag after reverted edits and ignores field key order', () => {
  const first = state(1, { article: { title: 'Opening', count: 0 }, list: [{ id: 'p', value: -0 }] });
  const log = createSurfaceSyncLog(first);
  const middle = recordSurfaceAck(log, { surface: 'web', rev: 2, currentDocState: state(2) });
  const current = state(3, { list: [{ value: 0, id: 'p' }], article: { count: 0, title: 'Opening' } });
  const stale = detectStaleSurfaces(middle, current);
  assert.deepEqual(stale.slice(0, 2), [
    { surface: 'email', ackRev: 1, currentRev: 3, deltas: [] },
    { surface: 'tui', ackRev: 1, currentRev: 3, deltas: [] },
  ]);
  assert.deepEqual(detectStaleSurfaces(log, { ...current, rev: 1 }), []);
});

test('rejects out-of-order snapshots and conflicting data for the head revision', () => {
  assert.throws(() => createSurfaceSyncLog(start, { history: [state(1), state(0)] }),
    refused('sync-order', 'options.history'));
  assert.throws(() => createSurfaceSyncLog(start, { history: [start] }), refused('sync-order', 'options.history'));
  const log = createSurfaceSyncLog(start);
  assert.throws(() => detectStaleSurfaces(log, state(1)), refused('sync-regression', 'currentDocState.rev'));
  assert.throws(() => detectStaleSurfaces(log, state(2)), refused('sync-conflict', 'currentDocState'));
  assert.throws(() => recordSurfaceAck(log, { surface: 'tui', rev: 2, currentDocState: state(2) }),
    refused('sync-conflict', 'ack.currentDocState'));
});

test('rejects accessors without calling them', () => {
  let invoked = 0;
  const get = () => { invoked++; };
  const log = createSurfaceSyncLog(start);
  assert.throws(() => createSurfaceSyncLog({ get rev() { return get(); }, doc: start.doc }),
    badData('initialState.rev'));
  assert.throws(() => createSurfaceSyncLog(start, { get history() { return get(); } }),
    badData('options.history'));
  assert.throws(() => createSurfaceSyncLog(start, { watermarks: { get mail() { return get(); } } }),
    badData('watermarks.mail'));
  assert.throws(() => recordSurfaceAck(log, { surface: 'web', set rev(value) { get(); } }),
    badData('ack.rev'));
  assert.throws(() => detectStaleSurfaces({ ...log, get history() { get(); return []; } }, start),
    badData('log.history'));
  const items = Object.defineProperty([0], 0, { get, enumerable: true });
  assert.throws(() => detectStaleSurfaces(log, state(3, { items })),
    badData('currentDocState.doc.fields.items.0'));
  const metadata = Object.defineProperty({}, 'headline', { get, enumerable: true });
  assert.throws(() => createSurfaceSyncLog(state(0, { metadata })),
    badData(`${fieldPath}.metadata.headline`));
  assert.equal(invoked, 0);
});

test('accepts null records and rejects custom prototypes', () => {
  const plain = Object.assign(Object.create(null), { topic: 'Workshops' });
  const initial = Object.assign(Object.create(null), state(0, plain));
  const log = createSurfaceSyncLog(initial);
  assert.deepEqual(log.history[0].doc.fields, { topic: 'Workshops' });
  assert.throws(() => createSurfaceSyncLog(Object.create(start)), badData('initialState'));
  assert.throws(() => createSurfaceSyncLog(state(0, Object.create(plain))), badData(fieldPath));
  const inherited = Object.create({ get rev() { return assert.fail('inherited accessor ran'); } });
  assert.throws(() => recordSurfaceAck(log, inherited), badData('ack'));
  class Items extends Array {}
  for (const items of [new Items('entry'), Object.setPrototypeOf([], null)]) {
    assert.throws(() => createSurfaceSyncLog(state(0, { items })), badData(`${fieldPath}.items`));
  }
});

test('rejects million-slot sparse arrays before reading indexed properties', () => {
  const sparse = new Array(1e6);
  sparse[999999] = 'last';
  let reads = 0;
  const tracked = new Proxy(sparse, {
    get() { assert.fail('ordinary property access on untrusted input'); },
    getOwnPropertyDescriptor(target, key) {
      reads++;
      assert.equal(key, 'length');
      return Object.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.throws(() => createSurfaceSyncLog(start, { history: tracked }), badData('options.history'));
  assert.throws(() => createSurfaceSyncLog(state(0, { items: tracked })), badData(`${fieldPath}.items`));
  assert.equal(reads, 2);
  const disguised = Object.assign(new Array(1), { extra: 1 });
  assert.throws(() => createSurfaceSyncLog(state(0, { items: disguised })),
    badData(`${fieldPath}.items`));
});

test('rejects invalid container and field data types', () => {
  for (const bad of [null, 1, 'entry', [], new Date(), new Map()]) {
    assert.throws(() => createSurfaceSyncLog(bad), badData('initialState'));
    assert.throws(() => createSurfaceSyncLog(start, bad), badData('options'));
    assert.throws(() => recordSurfaceAck(createSurfaceSyncLog(start), bad), badData('ack'));
  }
  assert.throws(() => createSurfaceSyncLog(start, { history: null }), badData('options.history'));
  assert.throws(() => createSurfaceSyncLog(start, { watermarks: { web: 2 } }), badData('watermarks.web'));
  const cyclic = { self: null };
  cyclic.self = cyclic;
  for (const value of [undefined, Infinity, 1n, Symbol(), () => {}, new Date()]) {
    assert.throws(() => createSurfaceSyncLog(state(0, { value })), badData(`${fieldPath}.value`));
  }
  assert.throws(() => createSurfaceSyncLog(state(0, { value: cyclic })),
    badData(`${fieldPath}.value.self`));
});

test('deeply freezes detached log and drift data', () => {
  const initial = state(1, { items: [{ id: 'a' }] });
  const current = state(2, { items: [{ id: 'b' }] });
  const log = createSurfaceSyncLog(initial);
  const next = recordSurfaceAck(log, { surface: 'web', rev: 2, currentDocState: current });
  const report = detectStaleSurfaces(next, current);
  function frozen(value) {
    if (value === null || typeof value !== 'object') return;
    assert.ok(Object.isFrozen(value));
    Object.values(value).forEach(frozen);
  }
  for (const value of [log, next, report, detectStaleSurfaces(log, initial)]) frozen(value);
  assert.throws(() => Object.assign(next.watermarks.web, { rev: 0 }), TypeError);
  assert.throws(() => Object.assign(report[0].deltas[0].after, { 0: 'entry' }), TypeError);
  initial.doc.fields.items[0].id = 'changed';
  current.doc.fields.items[0].id = 'changed';
  assert.deepEqual(report[0].deltas, [{ field: 'doc.items', before: [{ id: 'a' }], after: [{ id: 'b' }] }]);
});
