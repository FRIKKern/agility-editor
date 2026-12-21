import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFieldMigration, planFieldMigration, undoFieldMigration } from './field-migrate.js';
import { reader } from './field-migrate-read.js';
import { OpRefused } from './place.js';

const block = (name) => ({ id: name, type: 'paragraph', binding: { field: name, fallback: 'Pending' } });
const rename = { op: 'renameField', from: 'title', to: 'heading' };
const fixture = () => ({ fields: { title: 'Sample', aside: 'Other' }, blocks: [block('title')] });
const refused = (code) => (error) => error instanceof OpRefused && error.code === code;

/** A proxy over `target` that counts each trap per key. */
function counted(target) {
  const log = [];
  const handler = {};
  for (const trap of ['get', 'getOwnPropertyDescriptor', 'ownKeys', 'getPrototypeOf', 'has']) {
    handler[trap] = (...args) => {
      log.push(trap === 'ownKeys' || trap === 'getPrototypeOf' ? trap : `${trap}:${String(args[1])}`);
      return Reflect[trap](...args);
    };
  }
  return { proxy: new Proxy(target, handler), log };
}
const tally = (log) => log.reduce((all, entry) => ({ ...all, [entry]: (all[entry] ?? 0) + 1 }), {});

test('a block shared by the document and a surface is described once per call and never got', () => {
  const shared = counted({ id: 'title', type: 'paragraph', binding: { field: 'title' } });
  const doc = { fields: { title: 'Sample' }, blocks: [shared.proxy] };
  const result = applyFieldMigration(doc, { web: { blocks: [shared.proxy] } }, rename);
  assert.equal(result.surfaces.web.blocks[0].binding.field, 'heading');
  assert.equal(result.doc.blocks[0].binding.field, 'heading');
  const counts = tally(shared.log);
  assert.equal(counts.ownKeys, 1);
  assert.equal(counts.getPrototypeOf, 1);
  for (const key of ['id', 'type', 'binding']) assert.equal(counts[`getOwnPropertyDescriptor:${key}`], 1);
  assert.equal(shared.log.some((entry) => entry.startsWith('get:') || entry.startsWith('has:')), false);
});

test('symbol, hidden and accessor keys are described and refused; a list length is described too', () => {
  const hidden = Object.defineProperty({ fields: { title: 'x' } }, 'secret', { value: 1, enumerable: false });
  const marked = { fields: { title: 'x' }, [Symbol('mark')]: 1 };
  let ran = false;
  const getter = { fields: { title: 'x' }, get blocks() { ran = true; return []; } };
  for (const doc of [hidden, marked, getter]) {
    assert.throws(() => applyFieldMigration(doc, {}, rename), refused('migration-data'));
  }
  assert.equal(ran, false);
  const list = counted(['title']);
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' } }, {},
    { op: 'mergeFields', from: list.proxy, to: 'y' }), refused('field-source'));
  assert.ok(list.log.includes('getOwnPropertyDescriptor:length'));
  const sym = counted({ fields: { title: 'x' }, [Symbol('mark')]: 1 });
  assert.throws(() => applyFieldMigration(sym.proxy, {}, rename), refused('migration-data'));
  assert.ok(sym.log.includes('getOwnPropertyDescriptor:Symbol(mark)'));
});

test('a planted Object.prototype.writable getter never runs on an accessor input', () => {
  let fired = 0;
  Object.defineProperty(Object.prototype, 'writable', { get() { fired++; return true; }, configurable: true });
  try {
    const doc = { fields: { title: 'x' }, get blocks() { return []; } };
    assert.throws(() => applyFieldMigration(doc, {}, rename), refused('migration-data'));
    assert.throws(() => reader().read('migration-inverse', doc, 'blocks'), refused('migration-inverse'));
  } finally {
    delete Object.prototype['writable'];
  }
  assert.equal(fired, 0);
});

test('one reader asked twice about a failing proxy asks its trap once and refuses both times', () => {
  let calls = 0;
  const failing = new Proxy({}, { ownKeys() { calls++; throw new Error('trap'); } });
  const r = reader();
  for (let i = 0; i < 2; i++) assert.throws(() => r.copy(failing, 'doc'), refused('migration-data'));
  assert.equal(calls, 1);
  let described = 0;
  const broken = new Proxy({ a: 1 }, { getOwnPropertyDescriptor() { described++; throw new Error('trap'); } });
  for (let i = 0; i < 2; i++) assert.throws(() => r.copy(broken, 'doc'), refused('migration-data'));
  assert.equal(described, 1);
});

test('a proxy revoked after its first read keeps the face it showed to the same reader', () => {
  const { proxy, revoke } = Proxy.revocable({ a: [1, { b: 'c' }] }, {});
  const r = reader();
  const first = r.copy(proxy, 'doc');
  revoke();
  assert.deepEqual(r.copy(proxy, 'doc'), first);
  assert.throws(() => reader().copy(proxy, 'doc'), refused('migration-data'));
});

test('a callable proxy is refused before any of its traps runs', () => {
  const trapped = [];
  const handler = new Proxy({}, { get: (_, trap) => (trapped.push(trap), undefined) });
  const callable = new Proxy(function () {}, handler);
  assert.throws(() => applyFieldMigration(callable, {}, rename), refused('migration-data'));
  assert.throws(() => applyFieldMigration(fixture(), { web: callable }, rename), refused('migration-data'));
  assert.throws(() => undoFieldMigration(fixture(), {}, callable), refused('migration-inverse'));
  assert.deepEqual(trapped, []);
});

test('polluted prototypes and replaced built-ins after load change nothing', () => {
  // Typed bindings are checked by binding.js, which still calls live array methods: these flows bind no typed field.
  const web = () => ({ web: { blocks: [block('title')] } });
  const split = { op: 'splitField', from: 'title', into: ['a', 'b'], separator: ' ' };
  const merge = { op: 'mergeFields', from: ['title', 'aside'], to: 'label', separator: ' / ' };
  const coerce = { op: 'coerceFieldType', field: 'count', to: 'number' };
  const run = () => {
    const renamed = applyFieldMigration(fixture(), web(), rename);
    return { renamed, restored: undoFieldMigration(renamed.doc, renamed.surfaces, renamed.inverse),
      split: applyFieldMigration({ fields: { title: 'One Two Three' } }, {}, split).doc,
      merge: applyFieldMigration({ fields: fixture().fields }, {}, merge).doc.fields,
      coerce: applyFieldMigration({ fields: { count: ' 12 ' } }, {}, coerce).doc.fields };
  };
  const expected = run();
  const boom = () => { throw new Error('live built-in'); };
  /** @type {[object, PropertyKey, unknown][]} */
  const swaps = [[Object.prototype, 'schema', 'planted'], [Object.prototype, 'block', 'planted'],
    [Object.prototype, 'take', 'planted'], [Object.prototype, 'separator', 7], [Object.prototype, 'op', 1],
    [Object.prototype, 'default', 'planted'], [Object.prototype, 'id', 'planted'], [Array.prototype, '0', 'x'],
    [String.prototype, Symbol.split, boom], [JSON, 'stringify', boom], [globalThis, 'structuredClone', boom],
    [globalThis, 'String', boom], [globalThis, 'Number', boom], [Set.prototype, 'has', boom],
    [Map.prototype, 'get', boom], [RegExp.prototype, 'test', boom], [RegExp.prototype, 'exec', boom]];
  for (const key of ['split', 'trim', 'toLowerCase', 'startsWith']) swaps.push([String.prototype, key, boom]);
  for (const key of ['map', 'filter', 'find', 'findIndex', 'includes', 'indexOf', 'push', 'sort', 'join',
    'some', 'every', 'forEach', 'entries', 'slice', 'toSpliced', Symbol.iterator]) {
    swaps.push([Array.prototype, key, boom]);
  }
  const saved = swaps.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  let got, failure;
  // No iterator, array method or assert runs while the built-ins are swapped.
  for (let i = 0; i < swaps.length; i++) {
    Object.defineProperty(swaps[i][0], swaps[i][1], { value: swaps[i][2], configurable: true, writable: true });
  }
  try {
    got = run();
  } catch (error) {
    failure = error;
  } finally {
    for (let i = swaps.length - 1; i >= 0; i--) {
      if (saved[i]) Object.defineProperty(swaps[i][0], swaps[i][1], saved[i]);
      else delete swaps[i][0][swaps[i][1]];
    }
  }
  assert.equal(failure?.stack, undefined);
  assert.deepEqual(got, expected);
  assert.equal(Object.hasOwn(got.renamed.doc, 'schema'), false);
});

test('results are ordinary objects and a __proto__ key stays own data', () => {
  const doc = { fields: { title: 'Sample' }, blocks: [JSON.parse('{"id":"x","__proto__":{"planted":1}}')] };
  const result = applyFieldMigration(doc, {}, rename);
  assert.equal(Object.getPrototypeOf(result.doc), Object.prototype);
  assert.equal(Object.getPrototypeOf(result.doc.fields), Object.prototype);
  assert.equal(Object.getPrototypeOf(result.plan.rewrites), Array.prototype);
  const kept = result.doc.blocks[0];
  assert.equal(Object.getPrototypeOf(kept), Object.prototype);
  assert.deepEqual(Object.getOwnPropertyDescriptor(kept, '__proto__').value, { planted: 1 });
  assert.equal(kept.planted, undefined);
});

test('an inverse copied with its symbol undoes; a forged or accessor inverse is refused unread', () => {
  const doc = fixture(), surfaces = { web: { blocks: [block('title')] } };
  const result = applyFieldMigration(doc, surfaces, rename);
  const copied = { ...result.inverse };
  assert.deepEqual(undoFieldMigration(result.doc, result.surfaces, copied), { doc, surfaces });
  const [key] = Object.getOwnPropertySymbols(result.inverse);
  let ran = false;
  const accessor = Object.defineProperty({}, key, { get() { ran = true; return {}; }, enumerable: true });
  assert.throws(() => undoFieldMigration(result.doc, result.surfaces, accessor), refused('migration-inverse'));
  assert.equal(ran, false);
  for (const inverse of [undefined, null, 'x', {}, { [Symbol('field-migration')]: {} }]) {
    assert.throws(() => undoFieldMigration(result.doc, result.surfaces, inverse), refused('migration-inverse'));
  }
  const failing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.throws(() => undoFieldMigration(result.doc, result.surfaces, failing), refused('migration-data'));
});

test('a plan is the same for a proxied and a plain migration', () => {
  const op = counted({ ...rename });
  assert.deepEqual(planFieldMigration(fixture(), {}, op.proxy), planFieldMigration(fixture(), {}, rename));
  assert.equal(op.log.some((entry) => entry.startsWith('get:')), false);
});
