import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import { createSession } from './session.js';

const open = /** @type {(d: unknown, s: unknown) => Loose} */ (/** @type {unknown} */ (createSession));

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ doc: ReturnType<typeof draft>, rev: string, undo: unknown[] }} Snap */
/** @typedef {{ applyUserOp: (i: unknown, w: unknown) => unknown, applyAgentEdit: (i: unknown) => unknown,
 *   mergeTraces: (t: unknown, w: unknown) => unknown, undo: (w: unknown) => unknown, redo: (w: unknown) => unknown,
 *   getSnapshot: () => Snap }} Loose */

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, ProxyCtor = Proxy, hasOwn = Object.hasOwn;

const draft = () => ({ _rev: 'start', type: 'page', title: 'First draft', sections: [{
  id: 'main', type: 'section',
  blocks: [{ id: 'lead', type: 'heading', heading: 'Standalone', level: 1 }, { id: 'card', type: 'callout' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places: { lead: { area: [1, 1, 4, 11] } } }, compact: { cols: 8 } },
    relations: [{ rel: 'lead', block: 'lead' }] } }] });
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });
const move = () => ({ op: 'place', frame: 'wide', id: 'lead', area: [2, 2, 5, 11] });
const fence = (rev = 'r1') => ({ ifRev: 'start', rev });
const edit = () => {
  const after = { ...draft(), _rev: 'r1', title: 'Second draft' };
  return { before: draft(), after, prevRev: 'start', rev: 'r1', actor: 'copy-agent', label: 'Retitled',
    fields: ['title'] };
};
const traces = () => [[{ clientId: 'a', seq: 1, lamport: 1, op: move() }]];
const session = () => open(draft(), schema());

/** Every trap a proxy can have, each counted in `log` as trap and key. @param {string[]} log */
const counting = (log) => {
  /** @type {Record<string, (...args: unknown[]) => unknown>} */ const handler = {};
  for (const trap of ['get', 'set', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'apply',
    'construct', 'defineProperty', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']) {
    handler[trap] = (...args) => {
      log.push(`${trap} ${typeof args[1] === 'string' ? args[1] : ''}`);
      const run = /** @type {(...args: unknown[]) => unknown} */ (Reflect[/** @type {keyof typeof Reflect} */ (trap)]);
      return run(...args);
    };
  }
  return handler;
};

/** Runs `body` with `fields` on `target`, then puts back what they replaced, by index.
 * @param {object} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = ownKeys(fields), before = names.map((name) => describe(target, name));
  try {
    for (let i = 0; i < names.length; i++) define(target, names[i], { configurable: true, ...fields[names[i]] });
    body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      const was = before[i];
      if (was) define(target, names[i], was);
      else remove(target, names[i]);
    }
  }
}

/** The code of the OpRefused `run` throws. @param {() => unknown} run */
function thrown(run) {
  /** @type {unknown} */ let caught;
  try { run(); } catch (error) { caught = error; }
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${String(caught)}`);
  return /** @type {OpRefused} */ (caught).code;
}

/** Each call with `bad` in one place, and the refusal it should give.
 * @param {unknown} bad @returns {[string, () => unknown, unknown][]} */
const everyPlace = (bad) => [
  ['draft', () => thrown(() => open(bad, schema())), 'draft'],
  ['schema', () => thrown(() => open(draft(), bad)), 'field-schema'],
  ['op', () => session().applyUserOp(bad, fence()), { ok: false, reason: 'invalid-op', code: 'op', findings: [] }],
  ['write', () => session().applyUserOp(move(), bad),
    { ok: false, reason: 'invalid-op', code: 'write', findings: [] }],
  ['edit', () => session().applyAgentEdit(bad), { ok: false, reason: 'invalid-edit', code: 'edit', findings: [] }],
  ['traces', () => session().mergeTraces(bad, { ...fence(), baseRev: 'start' }),
    { ok: false, reason: 'invalid-trace', code: 'trace', findings: [] }],
  ['merge write', () => session().mergeTraces(traces(), bad),
    { ok: false, reason: 'invalid-trace', code: 'write', findings: [] }],
  ['undo write', () => session().undo(bad), { ok: false, reason: 'stale-revision' }],
];

test('plain arguments give the same answers as before', () => {
  const s = session();
  deepEqual(s.applyUserOp(move(), fence()), { ok: true });
  deepEqual(s.undo({ ifRev: 'r1', rev: 'r2' }), { ok: true });
  deepEqual(s.redo({ ifRev: 'r2', rev: 'r3' }), { ok: true });
  deepEqual(session().applyAgentEdit(edit()), { ok: true });
  const merged = /** @type {Data} */ (session().mergeTraces(traces(), { ...fence(), baseRev: 'start' }));
  equal(merged.ok, true);
  const snap = s.getSnapshot();
  equal(Object.getPrototypeOf(snap.doc), Object.prototype);
  deepEqual(snap.doc.sections[0].layout.frames.wide.places.lead.area, [2, 2, 5, 11]);
});

test('a getter anywhere in an argument is refused and never called', () => {
  let calls = 0;
  const sly = () => {
    const value = { ifRev: 'start' };
    define(value, 'rev', { get() { calls++; return 'r1'; }, enumerable: true });
    return value;
  };
  for (const [place, run, want] of everyPlace(sly())) deepEqual(run(), want, place);
  const deep = draft();
  define(deep.sections[0].blocks[0], 'heading', { get() { calls++; return 'x'; }, enumerable: true });
  equal(thrown(() => open(deep, schema())), 'draft');
  const op = move();
  define(op.area, '0', { get() { calls++; return 2; }, enumerable: true });
  deepEqual(session().applyUserOp(op, fence()), { ok: false, reason: 'invalid-op', code: 'op', findings: [] });
  equal(calls, 0);
});

test('a proxy argument is read once per key and its get trap never runs', () => {
  for (const [name, make, run] of /** @type {[string, () => object, (v: unknown) => unknown][]} */ ([
    ['op', move, (v) => session().applyUserOp(v, fence())],
    ['write', fence, (v) => session().applyUserOp(move(), v)],
    ['draft', draft, (v) => open(v, schema()).getSnapshot()],
    ['edit', edit, (v) => session().applyAgentEdit(v)],
  ])) {
    /** @type {string[]} */ const log = [];
    run(new ProxyCtor(make(), counting(log)));
    ok(log.length > 0, name);
    equal(log.filter((entry) => entry.startsWith('get ')).length, 0, `${name}: ${log.join(', ')}`);
    equal(new Set(log).size, log.length, `${name} read a key twice: ${log.join(', ')}`);
  }
});

test('a callable proxy is refused with the code of where it sits before any trap fires', () => {
  /** @type {string[]} */ const log = [];
  const callable = new ProxyCtor(function () {}, counting(log));
  for (const [place, run, want] of everyPlace(callable)) deepEqual(run(), want, place);
  const op = { ...move(), area: callable };
  deepEqual(session().applyUserOp(op, fence()), { ok: false, reason: 'invalid-op', code: 'op', findings: [] });
  equal(log.length, 0, log.join(', '));
});

test('a throwing or revoked proxy is refused as data, and what it throws never escapes', () => {
  const boom = new ProxyCtor({}, { ownKeys() { throw new Error('boom'); },
    getPrototypeOf() { throw new Error('boom'); } });
  const { proxy, revoke } = ProxyCtor.revocable({}, {});
  revoke();
  for (const bad of [boom, proxy]) for (const [place, run, want] of everyPlace(bad)) deepEqual(run(), want, place);
});

test('planted prototype keys answer no missing field', () => {
  const s = session();
  planted(Object.prototype, { ifRev: { value: 'start', writable: true }, label: { get() { throw new Error('x'); } } },
    () => deepEqual(s.applyUserOp(move(), { rev: 'r1' }), { ok: false, reason: 'stale-revision' }));
  let calls = 0;
  planted(Array.prototype, { 9: { get() { calls++; return 'x'; } }, 40: { get() { calls++; return 'x'; } } }, () => {
    deepEqual(s.applyUserOp([move()], fence()), { ok: true });
    deepEqual(s.undo({ ifRev: 'r1', rev: 'r2' }), { ok: true });
  });
  equal(calls, 0);
  const fields = s.getSnapshot().doc;
  ok(!hasOwn(fields, 'ifRev'));
});

test('built-ins the session uses on its own lists, sets and strings are taken at load', () => {
  const broken = { value() { throw new Error('replaced'); }, writable: true };
  const s = session();
  planted(Array.prototype, { push: broken, pop: broken, shift: broken, flatMap: broken, find: broken }, () => {
    planted(String.prototype, { trim: broken }, () => {
      deepEqual(s.applyUserOp(move(), fence()), { ok: true });
      deepEqual(s.undo({ ifRev: 'r1', rev: 'r2' }), { ok: true });
      deepEqual(s.redo({ ifRev: 'r2', rev: 'r3' }), { ok: true });
    });
  });
  planted(globalThis, { structuredClone: broken }, () => equal(s.getSnapshot().rev, 'r3'));
  equal(s.getSnapshot().undo.length, 1);
});

test('a missing field schema is refused as one, never a raw TypeError', () => {
  for (const bad of [null, undefined, 0, 'page', []]) {
    equal(thrown(() => open(draft(), bad)), 'field-schema', String(bad));
  }
});

test('a planted Array.prototype[0] neither answers nor swallows an undo or redo step', () => {
  let calls = 0;
  const ghost = { before: draft(), after: draft(), attribution: { actor: 'ghost', label: 'Ghost' } };
  const s = session();
  planted(Array.prototype, { 0: { get() { calls++; return ghost; }, set() { calls++; } } }, () => {
    deepEqual(s.applyAgentEdit(edit()), { ok: true });
    deepEqual(s.undo({ ifRev: 'r1', rev: 'r2' }), { ok: true });
    deepEqual(s.redo({ ifRev: 'r2', rev: 'r3' }), { ok: true });
    deepEqual(s.undo({ ifRev: 'r3', rev: 'r4' }), { ok: true });
    deepEqual(s.undo({ ifRev: 'r4', rev: 'r5' }), { ok: false, reason: 'nothing-to-undo' });
  });
  const snap = /** @type {{ doc: Data, undo: unknown[], redo: { actor: string }[] }} */ (
    /** @type {unknown} */ (s.getSnapshot()));
  equal(snap.doc.title, 'First draft');
  deepEqual([snap.undo.length, snap.redo.length, snap.redo[0].actor], [0, 1, 'copy-agent']);
  equal(calls, 0);
});

test('the draft an agent edit leaves has no prototype, so a planted key never answers a later read of it', () => {
  let calls = 0;
  const s = open(draft(), { type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' },
    { name: 'summary', title: 'Summary', type: 'text' }] });
  deepEqual(s.applyAgentEdit(edit()), { ok: true });
  planted(Object.prototype, { binding: { get() { calls++; return undefined; } } }, () => {
    const bind = { op: 'bind-field', id: 'lead', field: 'summary', fallback: 'Untitled' };
    deepEqual(s.applyUserOp(bind, { ifRev: 'r1', rev: 'r2' }), { ok: true });
    deepEqual(s.undo({ ifRev: 'r2', rev: 'r3' }), { ok: true });
  });
  equal(calls, 0);
});
