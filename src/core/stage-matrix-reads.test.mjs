import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStageMatrix, canPromoteSurface, planStageRollback } from './stage-matrix.js';

const pass = () => ({ ok: true, issues: [] });
const evidence = (hex, revision) => ({
  checkpoint: { digest: `sha256:${hex.repeat(64)}`, revision },
  checks: { parity: pass(), accessibility: pass(), bindings: pass() },
});
/** @returns {any} */
const tier1 = () => ({ web: evidence('a', '1'), mail: evidence('b', '2'), tui: evidence('c', '3') });
const ready = { web: [], email: [], tui: [] };
const blockersOf = (matrix) => ({
  web: [...matrix.surfaces.web.blockers], email: [...matrix.surfaces.email.blockers],
  tui: [...matrix.surfaces.tui.blockers],
});

/** A proxy over `target` counting each own-descriptor and prototype read, by key. */
function counted(target, reads) {
  return new Proxy(target, {
    getOwnPropertyDescriptor(object, key) {
      reads[key] = (reads[key] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    getPrototypeOf(object) {
      reads['[[Prototype]]'] = (reads['[[Prototype]]'] ?? 0) + 1;
      return Reflect.getPrototypeOf(object);
    },
  });
}

test('one call reads each (object, key) once, however often a record is shared', () => {
  const reads = Object.create(null);
  const report = counted(pass(), reads);
  const checks = { parity: report, accessibility: report, bindings: report };
  const row = (hex) => ({ checkpoint: { digest: `sha256:${hex}`, revision: '1' }, checks });
  const matrix = buildStageMatrix({ web: row('a'), mail: row('b'), tui: row('c') });
  assert.equal(matrix.ready, true);
  assert.deepEqual({ ...reads }, { '[[Prototype]]': 1, ok: 1, issues: 1, surface: 1 });

  const rowReads = Object.create(null);
  const checked = { parity: true, accessibility: true, bindings: true };
  const shared = counted({ checkpoint: evidence('d', '4').checkpoint, checks: checked }, rowReads);
  const surfaces = { web: shared, email: shared, tui: shared };
  assert.equal(canPromoteSurface({ surfaces }, 'web'), true);
  assert.deepEqual({ ...rowReads }, { '[[Prototype]]': 1, checks: 1, checkpoint: 1 });
  for (const key of Object.keys(rowReads)) delete rowReads[key];
  assert.equal(planStageRollback({ surfaces }).ok, true);
  assert.deepEqual({ ...rowReads }, { '[[Prototype]]': 1, checkpoint: 1 });
});

test('a hidden own key is no field, and a hidden alias is refused rather than read', () => {
  const hide = (record, key) => Object.defineProperty(record, key, { enumerable: false });
  const input = tier1();
  hide(input.web.checkpoint, 'digest');
  hide(input.mail.checks.parity, 'ok');
  hide(input.tui.checks, 'bindings');
  assert.deepEqual(blockersOf(buildStageMatrix(input)),
    { web: ['checkpoint-invalid'], email: ['parity'], tui: ['bindings'] });

  const hiddenRow = tier1();
  hide(hiddenRow, 'tui');
  assert.deepEqual(blockersOf(buildStageMatrix(hiddenRow)).tui,
    ['checkpoint-invalid', 'parity', 'accessibility', 'bindings']);
  const matrix = buildStageMatrix(tier1());
  const surfaces = hide({ ...matrix.surfaces }, 'web');
  assert.equal(canPromoteSurface({ surfaces }, 'tui'), false);
  assert.deepEqual(planStageRollback({ surfaces }, 'web').blockers,
    [{ surface: 'web', code: 'checkpoint-unavailable' }]);
});

test('replaced String, Array and Object members change no answer', () => {
  const saved = {
    trim: String.prototype.trim, push: Array.prototype.push, filter: Array.prototype.filter,
    every: Array.prototype.every, hasOwn: Object.hasOwn, describe: Object.getOwnPropertyDescriptor,
    freeze: Object.freeze, isArray: Array.isArray, proto: Object.getPrototypeOf,
  };
  const input = tier1();
  input.mail.checks.bindings = { ok: false, issues: [] };
  const expected = { web: [], email: ['bindings'], tui: [] };
  try {
    String.prototype.trim = () => 'changed';
    Array.prototype.push = () => { throw new Error('push'); };
    Array.prototype.filter = () => { throw new Error('filter'); };
    /** @type {any} */ (Array.prototype).every = () => true;
    Object.hasOwn = () => false;
    Object.getOwnPropertyDescriptor = () => undefined;
    Object.freeze = (value) => value;
    /** @type {any} */ (Array).isArray = () => false;
    Object.getPrototypeOf = () => ({});
    const matrix = buildStageMatrix(input);
    assert.deepEqual(blockersOf(matrix), expected);
    assert.equal(matrix.ready, false);
    assert.equal(canPromoteSurface(matrix, 'web'), false);
    const plan = planStageRollback(matrix);
    assert.equal(plan.ok, true);
    assert.equal(plan.steps.length, 3);
    assert.equal(Reflect.getOwnPropertyDescriptor(matrix.surfaces.web.checkpoint, 'digest').writable, false);
  } finally {
    String.prototype.trim = saved.trim;
    Array.prototype.push = saved.push;
    Array.prototype.filter = saved.filter;
    Array.prototype.every = saved.every;
    Object.hasOwn = saved.hasOwn;
    Object.getOwnPropertyDescriptor = saved.describe;
    Object.freeze = saved.freeze;
    Array.isArray = saved.isArray;
    Object.getPrototypeOf = saved.proto;
  }
  assert.equal(Array.prototype.push, saved.push);
  assert.deepEqual(blockersOf(buildStageMatrix(tier1())), ready);
});

test('a setter planted on Object.prototype never swallows a blocker or a step', () => {
  const caught = [];
  const plant = (key) => Object.defineProperty(Object.prototype, key, {
    configurable: true, get() { return undefined; }, set(value) { caught.push([key, value]); },
  });
  const input = tier1();
  delete input.tui;
  try {
    for (const key of ['0', '1', '2', '3', 'surfaces', 'web', 'parity', 'digest', 'steps', 'blockers']) plant(key);
    const matrix = buildStageMatrix(input);
    assert.deepEqual(Object.getOwnPropertyNames(matrix.surfaces), ['web', 'email', 'tui']);
    assert.deepEqual([...matrix.surfaces.tui.blockers], ['checkpoint-missing', 'parity', 'accessibility', 'bindings']);
    assert.equal(matrix.ready, false);
    assert.equal(Object.hasOwn(matrix.surfaces.web.checkpoint, 'digest'), true);
    const plan = planStageRollback(matrix);
    assert.deepEqual([...plan.blockers], [{ surface: 'tui', code: 'checkpoint-unavailable' }]);
    const one = planStageRollback(matrix, 'web');
    assert.equal(one.steps.length, 1);
    assert.equal(Object.hasOwn(one.steps, '0'), true);
  } finally {
    for (const key of ['0', '1', '2', '3', 'surfaces', 'web', 'parity', 'digest', 'steps', 'blockers']) {
      delete Object.prototype[key];
    }
  }
  assert.deepEqual(caught, []);
});

test('a read-only index planted on Array.prototype never blocks a blocker, a step or a list read', () => {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const input = tier1();
  delete input.tui;
  input.web.checks.parity = { ok: true, issues: [] };
  try {
    Object.defineProperty(Array.prototype, '0', { configurable: true, writable: false, value: 'planted' });
    const matrix = buildStageMatrix(input);
    const tui = ['checkpoint-missing', 'parity', 'accessibility', 'bindings'];
    assert.deepEqual(blockersOf(matrix), { ...ready, tui });
    assert.equal(planStageRollback(matrix, 'web').steps.length, 1);
    assert.deepEqual(planStageRollback(matrix).blockers, [{ surface: 'tui', code: 'checkpoint-unavailable' }]);
  } finally {
    delete Array.prototype[0];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
});

test('a list whose length is no safe count is no empty issue list', () => {
  for (const spoof of [-1, 0.5, 2 ** 53, 65536, '0', NaN]) {
    const issues = new Proxy([], {
      getOwnPropertyDescriptor(object, key) {
        const found = Reflect.getOwnPropertyDescriptor(object, key);
        return key === 'length' ? { ...found, value: spoof } : found;
      },
    });
    const input = tier1();
    input.tui.checks.bindings = { ok: true, issues };
    assert.deepEqual(blockersOf(buildStageMatrix(input)).tui, ['bindings'], String(spoof));
  }
});

test('hostile and revoked proxies are no data, throw nothing and cost only their own row', () => {
  const trap = () => { throw new Error('trap'); };
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  let asked = 0;
  const shared = new Proxy({}, { getPrototypeOf() { asked += 1; throw new Error('trap'); } });
  const once = tier1();
  once.tui = shared;
  once.mail.checks = { parity: shared, accessibility: shared, bindings: shared };
  assert.deepEqual(blockersOf(buildStageMatrix(once)).email, ['parity', 'accessibility', 'bindings']);
  assert.equal(asked, 1, 'a shared hostile record is asked for its prototype once per call');
  const hostile = [
    revoked, new Proxy({}, { getOwnPropertyDescriptor: trap }), new Proxy({}, { getPrototypeOf: trap }),
    new Proxy({}, { getOwnPropertyDescriptor: () => ({ get() {}, value: 1 }) }),
  ];
  for (const proxy of hostile) {
    const input = tier1();
    input.tui = proxy;
    input.mail.checks.parity = proxy;
    input.web.checks.parity = { ok: true, issues: proxy };
    const matrix = buildStageMatrix(input);
    assert.deepEqual(blockersOf(matrix),
      { web: ['parity'], email: ['parity'], tui: ['checkpoint-invalid', 'parity', 'accessibility', 'bindings'] });
    assert.equal(canPromoteSurface({ surfaces: proxy }, 'web'), false);
    assert.equal(planStageRollback({ surfaces: { ...matrix.surfaces, tui: proxy } }).ok, false);
    assert.equal(planStageRollback({ surfaces: { ...matrix.surfaces, tui: proxy } }, 'web').ok, true);
  }
});
