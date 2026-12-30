// Agent sync reads snapshots, edits and writes as own data, each (object, key) once per call. Drafts as in
// agent-sync.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PERSON } from '../history/stack.js';
import { createAgentSync } from './agent-sync.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, SavedError = Error;
/** @returns {any} */
const draft = (rev, heading = 'Welcome', body = 'First') => ({
  _rev: rev, type: 'page',
  sections: [{ id: 's1', blocks: [
    { id: 'h1', type: 'heading', content: heading },
    { id: 'p1', type: 'text', content: body },
  ] }],
  summary: 'Draft',
});
/** @returns {any} */
const edit = (before, after, actor = 'copy-agent', label = 'Edited heading', fields = ['h1.content']) =>
  ({ rev: after._rev, prevRev: before._rev, actor, label, before, after, fields });
const STALE = { ok: false, reason: 'stale-revision' }, INVALID = { ok: false, reason: 'invalid-edit' };
const NO_REV = { name: 'TypeError', message: 'The starting snapshot needs a revision' };

// Runs `fn` with `target[key]` set to `value`, enumerable, then puts back what was there and an array's length.
function patched(target, key, value, fn) {
  const was = describe(target, key), length = Array.isArray(target) ? describe(target, 'length') : undefined;
  define(target, key, { value, writable: true, enumerable: true, configurable: true });
  try {
    return fn();
  } finally {
    if (was) define(target, key, was);
    else delete target[key];
    if (length) define(target, 'length', length);
  }
}

// What `fn` returns, or what it throws.
function outcome(fn) {
  try {
    return fn();
  } catch (error) {
    return { threw: `${error?.name}: ${error?.message}` };
  }
}
const thrower = (target = {}) => /** @type {any} */ (new Proxy(target, {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
  has() { throw new SavedError('has'); },
}));
const revoked = (target = {}) => {
  const r = Proxy.revocable(target, {});
  return r.revoke(), /** @type {any} */ (r.proxy);
};
/** A sync that has taken the agent's 'Hello' over 'start'. */
function agentSync() {
  const sync = createAgentSync(draft('start'));
  assert.deepEqual(sync.record(edit(draft('start'), draft('agent', 'Hello'))), { ok: true });
  return sync;
}

test('Object.prototype and Array.prototype never supply a revision, an edit, a write or a restored value', () => {
  const page = /** @type {any} */ ({ type: 'page' });
  assert.deepEqual(patched(Object.prototype, '_rev', 'start', () => outcome(() => createAgentSync(page))),
    { threw: `${NO_REV.name}: ${NO_REV.message}` });
  const { fields, ...unlisted } = edit(draft('start'), draft('agent', 'Hello'));
  const sync = createAgentSync(draft('start'));
  assert.deepEqual(patched(Object.prototype, 'fields', fields, () => sync.record(unlisted)), INVALID);
  const taken = agentSync();
  taken.record(edit(draft('agent', 'Hello'), draft('human', 'Hey'), PERSON));
  const undo = () => taken.undo(/** @type {any} */ ({ rev: 'undone' }));
  assert.deepEqual(patched(Object.prototype, 'ifRev', 'human', undo), STALE);
  const restore = () => taken.applyRestore(/** @type {any} */ ({ ifRev: 'human', rev: 'restored' }));
  assert.deepEqual(patched(Object.prototype, 'targetRev', 'start', restore),
    { ok: false, reason: 'restore-unavailable' });
  assert.equal(taken.rev, 'human');

  // The start has no list where the agent and the person each wrote one item: nothing restores that item.
  const start = { ...draft('start'), tags: 'none' }, agent = { ...draft('agent'), tags: ['a'] };
  const mixed = createAgentSync(start);
  mixed.record(edit(start, agent));
  mixed.record(edit(agent, { ...draft('human'), tags: ['b'] }, PERSON));
  const preview = patched(Array.prototype, 0, 'Polluted', () => mixed.previewUndo());
  assert.deepEqual(preview.restoreOffer.lostHumanEdits, [{ path: ['tags', 0], current: 'b' }]);
  assert.equal(Array.prototype.length, 0);
});

test('a revision ownKeys hides is none, a read that throws refuses the snapshot, and records may be wide', () => {
  const hidden = (/** @type {any} */ snapshot) => new Proxy(snapshot, {
    ownKeys: (t) => Reflect.ownKeys(t).filter((k) => k !== '_rev'),
  });
  assert.throws(() => createAgentSync(hidden(draft('start'))), NO_REV);
  const sync = agentSync();
  const next = (/** @type {any} */ after) => outcome(() => sync.record(edit(draft('agent', 'Hello'), after)));
  assert.deepEqual(next(hidden(draft('next', 'Hi'))), INVALID);
  assert.deepEqual(next(new Proxy(draft('next', 'Hi'), {
    getOwnPropertyDescriptor: (t, k) => {
      if (k === 'summary') throw new SavedError('describe');
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  })), INVALID);
  assert.equal(sync.rev, 'agent');

  const wide = /** @type {Record<string, number>} */ ({});
  for (let i = 0; i < 70000; i++) wide[`k${i}`] = i;
  assert.deepEqual(next({ ...draft('next', 'Hi'), wide }), { ok: true });
  assert.equal(sync.rev, 'next');
  assert.equal(Object.keys(sync.snapshot.wide).length, 70000);
});

test('throwing and revoked proxies, holes, spoofed lengths and list roots are refused as data', () => {
  for (const root of [revoked(), thrower(), revoked([]), Object.assign([], draft('start'))]) {
    assert.throws(() => createAgentSync(root), NO_REV);
  }
  const sync = agentSync();
  const listed = Object.assign([], edit(draft('agent'), draft('next')));
  for (const bad of [thrower(), revoked(), thrower([]), revoked([]), listed]) {
    assert.deepEqual(sync.record(bad), STALE);
    assert.deepEqual(sync.undo(bad), STALE);
    assert.deepEqual(sync.applyRestore(bad), STALE);
  }
  assert.deepEqual(sync.undo(Object.assign([], { ifRev: 'agent', rev: 'undone' })), STALE);

  const next = (/** @type {any} */ extra, fields = ['h1.content']) =>
    sync.record(edit(draft('agent', 'Hello'), { ...draft('next', 'Hi'), extra }, 'copy-agent', 'Edited', fields));
  assert.deepEqual(next(revoked()), INVALID);
  assert.deepEqual(next([thrower()]), INVALID);
  assert.deepEqual(next(() => 1), INVALID);
  assert.deepEqual(next(null, ['h1.content', , 'p1.content']), INVALID);
  const endless = new Proxy(['h1.content'], {
    get: (t, k, r) => k === 'length' ? Infinity : Reflect.get(t, k, r),
    getOwnPropertyDescriptor: (t, k) => k === 'length'
      ? { value: Infinity, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, k),
    has() { throw new SavedError('has'); },
  });
  assert.deepEqual(outcome(() => next(null, endless)), INVALID);
  assert.deepEqual(next(null, Object.assign(['h1.content'], { length: 70000 })), INVALID);
  assert.equal(sync.rev, 'agent');
  assert.deepEqual(sync.steps().map(({ rev }) => rev), ['agent']);
});

test('deep, cyclic and diamond-shaped snapshots are refused without a throw; small shared ones still count', () => {
  const sync = agentSync();
  const next = (/** @type {any} */ extra) =>
    outcome(() => sync.record(edit(draft('agent', 'Hello'), { ...draft('next', 'Hi'), extra })));
  const cyclic = /** @type {any} */ ({ id: 'loop' });
  cyclic.self = cyclic;
  assert.deepEqual(next(cyclic), INVALID);
  let deep = /** @type {any} */ ({ leaf: true });
  for (let i = 0; i < 600; i++) deep = { deep };
  assert.deepEqual(next(deep), INVALID);
  let diamond = /** @type {any} */ ({ leaf: 'x' });
  for (let i = 0; i < 40; i++) diamond = { a: diamond, b: diamond };
  assert.deepEqual(next(diamond), INVALID);
  assert.throws(() => createAgentSync({ ...draft('start'), cyclic }), NO_REV);
  assert.equal(sync.rev, 'agent');

  let small = /** @type {any} */ ({ leaf: 'x' }), tree = /** @type {any} */ ({ leaf: 'x' });
  for (let i = 0; i < 6; i++) small = { a: small, b: small }, tree = { a: tree, b: structuredClone(tree) };
  assert.deepEqual(next(small), { ok: true });
  assert.deepEqual(sync.snapshot.extra, tree);
});
