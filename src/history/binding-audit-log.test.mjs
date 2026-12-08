import assert from 'node:assert/strict';
import test from 'node:test';
import { appendBindingEvent, createBindingAuditLog, queryBindingHistory } from './binding-audit-log.js';

/** @param {Partial<import('./binding-audit-log.js').BindingEventInput>} [changes] */
function event(changes = {}) {
  return { kind: /** @type {const} */ ('bind'), elementId: 'intro:title', fieldId: 'story.title',
    rev: 4, surface: /** @type {const} */ ('web'), slot: /** @type {const} */ ('title'), ...changes };
}

/** @param {any} value */
const unchecked = (value) => value;

/** @param {object} value @param {PropertyKey} key */
function accessor(value, key) {
  return Object.defineProperty(value, key, { enumerable: true, get: () => assert.fail('input getter ran') });
}

test('creates a frozen empty log at an explicit revision', () => {
  const log = createBindingAuditLog({ rev: 4 });
  assert.deepEqual(log, { initialRev: 4, latestRev: 4, surfaces: { web: true, email: true, tui: true }, events: [] });
  const result = queryBindingHistory(log);
  assert.deepEqual(result, []);
  assert.ok([log, log.surfaces, log.events, result].every(Object.isFrozen));
});

test('appends bind, rebind, fallback and unbind in revision and insertion order', () => {
  const start = createBindingAuditLog({ rev: 4 });
  const bind = event();
  const rebind = event({ kind: 'rebind', rev: 6, fieldId: 'story.subtitle', surface: 'mail' });
  const fallback = event({ kind: 'fallback', rev: 6, fieldId: 'story.subtitle', surface: 'email', fallback: '' });
  const unbind = event({ kind: 'unbind', rev: 8, fieldId: 'story.subtitle', surface: 'tui' });
  const first = appendBindingEvent(start, bind);
  const latest = [rebind, fallback, unbind].reduce(appendBindingEvent, first);
  assert.deepEqual(latest.events, [bind, { ...rebind, surface: 'email' }, fallback, unbind]);
  assert.equal(latest.latestRev, 8);
  assert.deepEqual(first.events, [bind]);
  assert.deepEqual(start.events, []);
  bind.elementId = 'edited';
  assert.equal(latest.events[0].elementId, 'intro:title');
});

test('imports detached, deeply frozen history', () => {
  const row = event({ rev: 5, surface: 'mail' });
  const initial = { rev: 2, events: [row, event({ rev: 5, surface: 'tui' })] };
  const options = { surfaces: { mail: true, tui: true } };
  const log = createBindingAuditLog(initial, options);
  const recovered = createBindingAuditLog({ rev: log.initialRev, events: log.events }, { surfaces: log.surfaces });
  assert.deepEqual(recovered, log);
  const result = queryBindingHistory(log, { surface: 'mail' });
  assert.deepEqual(log.surfaces, { web: false, email: true, tui: true });
  assert.deepEqual(result, [{ ...row, surface: 'email' }]);
  assert.equal(row.surface, 'mail');
  assert.ok([log, log.surfaces, log.events, ...log.events, result].every(Object.isFrozen));
  assert.equal(Reflect.set(result[0], 'rev', 15), false);
  row.rev = 12;
  initial.events.pop();
  options.surfaces.mail = false;
  assert.equal(log.events.length, 2);
  assert.equal(result[0].rev, 5);
  assert.equal(log.surfaces.email, true);
});

test('requires permitted Tier-1 provenance and rejects conflicting aliases', () => {
  const scoped = createBindingAuditLog({ rev: 4 }, { surfaces: { mail: true, web: false } });
  assert.equal(appendBindingEvent(scoped, event({ surface: 'email' })).events[0].surface, 'email');
  assert.throws(() => appendBindingEvent(scoped, event({ surface: 'web' })), /event\.surface.*outside/);
  assert.throws(() => createBindingAuditLog({ rev: 4, events: [event()] }, { surfaces: {} }), /outside/);
  for (const email of [false, true]) {
    assert.throws(() => createBindingAuditLog({ rev: 4 }, { surfaces: { mail: true, email } }), /conflicting/);
  }
  for (const surfaces of [{ markdown: true }, { tui: 'true' }]) {
    assert.throws(() => createBindingAuditLog({ rev: 4 }, unchecked({ surfaces })), /surfaces/);
  }
  for (const surface of ['print', 'Mail', ' email', null, undefined, 1, ['web']]) {
    assert.throws(() => appendBindingEvent(scoped, event(unchecked({ surface }))), /event\.surface/);
  }
});

test('rejects invalid revisions and regressions across boundaries', () => {
  const start = createBindingAuditLog({ rev: 4 });
  const log = appendBindingEvent(start, event({ rev: 7 }));
  assert.throws(() => appendBindingEvent(start, event({ rev: 3 })), /revision regression/);
  assert.throws(() => appendBindingEvent(log, event({ rev: 6, elementId: 'summary', surface: 'tui' })), /regression/);
  assert.throws(() => createBindingAuditLog({ rev: 3, events: [event({ rev: 5 }), event()] }), /regression/);
  assert.equal(log.events.length, 1);
  for (const rev of [-1, NaN, Infinity, 1.5, 2 ** 53, '4', null, undefined, 4n]) {
    assert.throws(() => createBindingAuditLog(unchecked({ rev })), /initialState\.rev/);
    assert.throws(() => appendBindingEvent(log, event(unchecked({ rev }))), /event\.rev/);
  }
});

test('checks event kinds, IDs, slot names, mode compatibility and fallback types', () => {
  const log = createBindingAuditLog({ rev: 4 });
  const invalid = {
    kind: ['edit', '', 1, null], elementId: ['', ' only', '\u200b', 'a\0b', []],
    fieldId: ['', 'story..title', 'story.__proto__', 'story.name prototype', 4],
    slot: ['items', 'id', 'blocks', 'slots.title', 'toString', 'constructor', null],
    mode: ['media', 'url', null], fallback: [null, {}, false, 3],
  };
  for (const [key, values] of Object.entries(invalid)) {
    for (const value of values) {
      assert.throws(() => appendBindingEvent(log, event({ [key]: value })), new RegExp(`event\\.${key}`));
    }
  }
  assert.throws(() => appendBindingEvent(log, event({ kind: 'fallback' })), /event\.fallback/);
  assert.throws(() => appendBindingEvent(log, unchecked({ ...event(), extra: true })), /unexpected key/);
});

test('validates URL fallbacks for the action slot and primary link bindings', () => {
  const log = createBindingAuditLog({ rev: 4 });
  const action = { ...event({ kind: 'fallback', surface: 'mail', slot: 'action' }), fieldId: 'story.destination' };
  for (const fallback of ['/reserve', '../booking', '?tickets', 'https://example.test/book', 'tel:+47123']) {
    assert.equal(appendBindingEvent(log, { ...action, fallback }).events[0].fallback, fallback);
  }
  for (const fallback of ['', 'javascript:alert(1)', 'data:text/html,hello', '//example.test/path', '/\\evil.test',
    'https:///example.test', 'https://name:secret@example.test', '/path%0D', '/path%zz', '/path\u202e', ' /path ']) {
    assert.throws(() => appendBindingEvent(log, { ...action, fallback }), /safe URL fallback/);
    assert.throws(() => appendBindingEvent(log,
      { ...action, kind: 'rebind', slot: undefined, mode: 'link', fallback }), /safe URL fallback/);
  }
});

test('filters by field, element, surface alias and inclusive revision bounds', () => {
  const rows = [event(), event({ elementId: 'aside', rev: 5, surface: 'mail' }),
    event({ rev: 5, surface: 'email', fieldId: 'story.strapline' }), event({ rev: 6, surface: 'mail' }),
    event({ rev: 7, surface: 'tui' })];
  const log = createBindingAuditLog({ rev: 1, events: rows });
  const query = (filter) => queryBindingHistory(log, filter);
  assert.deepEqual(query({ fieldId: 'story.title' }), [0, 1, 3, 4].map((i) => log.events[i]));
  assert.deepEqual(query({ elementId: 'aside' }), [log.events[1]]);
  assert.deepEqual(query({ surface: 'mail' }), log.events.slice(1, 4));
  assert.deepEqual(query({ surface: 'email' }), query({ surface: 'mail' }));
  assert.deepEqual(query({ minRev: 5, maxRev: 5 }), log.events.slice(1, 3));
  assert.deepEqual(query({ maxRev: 4 }), log.events.slice(0, 1));
  assert.deepEqual(query({ minRev: 7 }), log.events.slice(4));
  assert.deepEqual(query({ fieldId: 'story.title', elementId: 'intro:title', surface: 'mail', minRev: 4, maxRev: 6 }),
    [log.events[3]]);
  assert.deepEqual(query({ fieldId: 'story.other' }), []);
  for (const filter of [null, [], { surface: 'print' }, { fieldId: 'story..title' }, { elementId: 1 },
    { minRev: -1 }, { maxRev: '6' }, { minRev: 6, maxRev: 5 }, { kind: 'bind' }]) {
    assert.throws(() => queryBindingHistory(log, unchecked(filter)), /filter/);
  }
});

test('requires plain records and accepts null prototypes', () => {
  const start = createBindingAuditLog({ rev: 4 });
  const nullRecord = (value) => Object.assign(Object.create(null), value);
  const state = nullRecord({ rev: 4, events: [nullRecord(event({ surface: 'mail' }))] });
  const log = createBindingAuditLog(state, nullRecord({ surfaces: nullRecord({ mail: true }) }));
  assert.equal(queryBindingHistory(log, nullRecord({ elementId: 'intro:title' }))[0].surface, 'email');
  assert.throws(() => createBindingAuditLog(Object.create(accessor({}, 'rev'))), /initialState/);
  assert.throws(() => appendBindingEvent(start, Object.create(accessor({}, 'elementId'))), /event/);
  const alteredArray = Object.setPrototypeOf([], Object.prototype);
  for (const value of [null, undefined, [], alteredArray, new Date(), new (class {})(), 1, 'web', () => {}]) {
    assert.throws(() => createBindingAuditLog(unchecked(value)), /initialState/);
    assert.throws(() => appendBindingEvent(start, unchecked(value)), /event/);
    assert.throws(() => queryBindingHistory(unchecked(value)), /log/);
  }
  assert.throws(() => appendBindingEvent({ ...log }, event({ surface: 'mail' })), /log/);
  assert.throws(() => createBindingAuditLog({ rev: 4 }, null), /options/);
});

test('rejects accessors, hidden properties and symbol keys', () => {
  const start = createBindingAuditLog({ rev: 4 });
  assert.throws(() => createBindingAuditLog(unchecked(accessor({}, 'rev'))), /initialState\.rev/);
  assert.throws(() => createBindingAuditLog({ rev: 4 }, accessor({}, 'surfaces')), /options\.surfaces/);
  assert.throws(() => createBindingAuditLog({ rev: 4 }, { surfaces: accessor({}, 'mail') }), /surfaces\.mail/);
  for (const key of ['kind', 'elementId', 'fieldId', 'rev', 'surface', 'slot', 'mode', 'fallback']) {
    assert.throws(() => appendBindingEvent(start, unchecked(accessor(event(), key))), /own enumerable data/);
  }
  assert.throws(() => queryBindingHistory(start, accessor({}, 'minRev')), /filter\.minRev/);
  assert.throws(() => queryBindingHistory(start, Object.defineProperty({}, 'surface', { value: 'web' })), /surface/);
  const setter = Object.defineProperty(event(), 'fallback', { enumerable: true, set: () => assert.fail('setter ran') });
  assert.throws(() => appendBindingEvent(start, setter), /event\.fallback/);
  assert.throws(() => appendBindingEvent(start, { ...event(), [Symbol('extra')]: 1 }), /unexpected key/);
});

test('rejects sparse and nonstandard arrays before reading events', () => {
  const sparse = [];
  sparse.length = 1_000_000;
  assert.throws(() => createBindingAuditLog({ rev: 4, events: sparse }), /dense array/);
  accessor(sparse, 0);
  sparse[999_999] = event();
  assert.throws(() => createBindingAuditLog({ rev: 4, events: sparse }), /dense array/);
  const disguised = Object.assign([event(), , event()], { surplus: event() });
  const subclass = new (class extends Array {})(event());
  for (const events of [disguised, subclass, Object.setPrototypeOf([event()], null), [event(), , event()],
    Object.assign([event()], { [Symbol('extra')]: true }), null, { 0: event(), length: 1 }]) {
    assert.throws(() => createBindingAuditLog({ rev: 4, events: unchecked(events) }), /array/);
  }
  assert.throws(() => createBindingAuditLog({ rev: 4, events: unchecked(accessor([event()], 0)) }),
    /initialState\.events\.0.*data property/);
  const hidden = Object.defineProperty([event()], 0, { enumerable: false });
  assert.throws(() => createBindingAuditLog({ rev: 4, events: hidden }), /own enumerable data/);
});
