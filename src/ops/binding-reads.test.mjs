import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBindingOp } from './binding.js';

/** @typedef {{ state: { section: { blocks: Record<string, unknown>[] }, doc: Record<string, Record<string, unknown>> },
 *   inverse: Record<PropertyKey, unknown> }} Done */
/** The op under test, typed for the hostile input these tests hand it. */
const run = /** @type {(state: unknown, op: unknown) => Done} */ (/** @type {unknown} */ (applyBindingOp));

const TRAPS = ['get', 'set', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'defineProperty',
  'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf', 'apply', 'construct'];

/** A proxy over `target` that counts each trap per key into `log`.
 * @param {object} target @param {Map<string, number>} log @param {string} name @returns {object} */
function watched(target, log, name) {
  /** @type {Record<string, (...args: unknown[]) => unknown>} */ const handler = {};
  for (const trap of TRAPS) {
    handler[trap] = (...args) => {
      const key = `${name} ${trap} ${typeof args[1] === 'symbol' ? 'symbol' : String(args[1])}`;
      log.set(key, (log.get(key) ?? 0) + 1);
      return Reflect.apply(Reflect[trap], undefined, args);
    };
  }
  return new Proxy(target, handler);
}

function fixture() {
  return {
    section: { blocks: [
      { type: 'heading', id: 'h', heading: 'Standalone', level: 1, text: 'Old', binding: { field: 'title' } },
      { type: 'text', id: 'p', text: 'Standalone' },
    ] },
    doc: { title: 'Live', hero: { subtitle: 'Sub' } },
    schema: { type: 'page', fields: [
      { name: 'title', title: 'Title', type: 'string' }, { name: 'hero.subtitle', title: 'Sub', type: 'text' },
    ] },
  };
}

/** The fixture with every object and list in it watched. @param {Map<string, number>} log */
function watchedFixture(log) {
  const f = fixture();
  const blocks = f.section.blocks.map((block, i) => watched({ ...block,
    ...(block.binding && { binding: watched(block.binding, log, `binding${i}`) }) }, log, `block${i}`));
  const fields = f.schema.fields.map((field, i) => watched(field, log, `field${i}`));
  return watched({
    section: watched({ blocks: watched(blocks, log, 'blocks') }, log, 'section'),
    doc: watched({ title: 'Live', hero: watched({ subtitle: 'Sub' }, log, 'hero') }, log, 'doc'),
    schema: watched({ type: 'page', fields: watched(fields, log, 'fields') }, log, 'schema'),
  }, log, 'state');
}

const OPS = [
  { op: 'bind-field', id: 'p', field: 'hero.subtitle', mode: 'text', fallback: 'F' },
  { op: 'unbind-field', id: 'h' },
  { op: 'set-bound-value', id: 'h', value: 'Edited' },
  { op: 'add-doc-field', field: { name: 'hero.note', title: 'Note', type: 'text' }, bindBlockId: 'p',
    initialValue: 'Seeded' },
  { op: 'remove-doc-field', field: 'title' },
];

test('each op reads the state and op once each, as own data, and runs no getter', () => {
  for (const op of OPS) {
    const log = new Map();
    const done = run(watchedFixture(log), watched(structuredClone(op), log, 'op'));
    const reads = [...log].filter(([key, count]) => count > 1 || / get | has | set | apply | construct /.test(key));
    assert.deepEqual(reads, [], op.op);
    const undo = new Map();
    run(done.state, watched(done.inverse, undo, 'inverse'));
    assert.deepEqual([...undo].filter(([key, count]) => count > 1 || / get | has /.test(key)), [], op.op);
  }
});

test('a callable proxy as state, op, value or field is refused before any of its traps runs', () => {
  const log = new Map();
  const callable = () => watched(function () {}, log, 'callable');
  const state = fixture();
  assert.throws(() => run(callable(), { op: 'unbind-field', id: 'h' }), { code: 'state' });
  assert.throws(() => run(state, callable()), { code: 'op' });
  assert.throws(() => run({ ...state, doc: callable() }, { op: 'unbind-field', id: 'h' }),
    { code: 'state' });
  assert.throws(() => run(state, { op: 'set-bound-value', id: 'h', value: callable() }),
    { code: 'binding-value' });
  assert.throws(() => run(state, { op: 'add-doc-field', field: callable() }), { code: 'field-schema' });
  assert.equal(log.size, 0);
});

test('an accessor on the op, state or a block is refused without running it', () => {
  let ran = 0;
  const getter = { enumerable: true, get: () => (ran++, 'h') };
  const op = Object.defineProperty({ op: 'unbind-field' }, 'id', getter);
  assert.throws(() => run(fixture(), op), { code: 'op' });
  const state = Object.defineProperty(fixture(), 'section', getter);
  assert.throws(() => run(state, { op: 'unbind-field', id: 'h' }), { code: 'state' });
  const blocky = fixture();
  Object.defineProperty(blocky.section.blocks[0], 'text', getter);
  assert.throws(() => run(blocky, { op: 'unbind-field', id: 'h' }), { code: 'state' });
  assert.equal(ran, 0);
});

test('a trap that throws is refused with an op code, never rethrown', () => {
  const boom = new Error('trap');
  const throwing = new Proxy({}, { ownKeys: () => { throw boom; }, getOwnPropertyDescriptor: () => { throw boom; } });
  for (const state of [throwing, { ...fixture(), section: throwing }, { ...fixture(), schema: throwing }]) {
    assert.throws(() => run(state, { op: 'unbind-field', id: 'h' }), { code: 'state' });
  }
  assert.throws(() => run(fixture(), throwing), { code: 'op' });
  assert.throws(() => run(fixture(), { op: 'set-bound-value', id: 'h', value: throwing }),
    { code: 'binding-value' });
});

test('a lying list length is refused before any item is described', () => {
  const log = new Map();
  const block = fixture().section.blocks[0];
  const lists = [Object.assign([block], { extra: 1 }), [block, , block]];
  const liar = new Proxy([block], {
    ownKeys: () => ['0', '1', 'length'],
    getOwnPropertyDescriptor: (t, key) => {
      log.set(String(key), (log.get(String(key)) ?? 0) + 1);
      return key === 'length' ? { value: 5, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  for (const blocks of [...lists, liar]) {
    const state = { ...fixture(), section: { blocks } };
    assert.throws(() => run(state, { op: 'unbind-field', id: 'h' }), { code: 'state' });
  }
  assert.deepEqual([...log.keys()], ['length']);
});

test('MISSING and an own undefined differ: an own initialValue of undefined is a seed, and refused', () => {
  const field = { name: 'note', title: 'Note', type: 'string' };
  const added = run(fixture(), { op: 'add-doc-field', field });
  assert.equal(Object.hasOwn(added.state.doc, 'note'), false);
  assert.throws(() => run(fixture(), { op: 'add-doc-field', field, initialValue: undefined }),
    { code: 'binding-value' });
});

test('an inverse copied as ordinary data still restores, and a forged one is refused', () => {
  const before = fixture();
  const done = run(before, { op: 'set-bound-value', id: 'h', value: 'Edited' });
  const [token] = Object.getOwnPropertySymbols(done.inverse);
  const copied = { op: done.inverse.op, [token]: structuredClone(done.inverse[token]) };
  assert.deepEqual(run(done.state, copied).state, before);
  for (const payload of [null, { update: {}, reverse: 'drop' }, { update: { value: { path: ['__proto__'] } },
    reverse: 'set-bound-value' }]) {
    assert.throws(() => run(done.state, { op: 'set-bound-value', [token]: payload }), { code: 'op' });
  }
});
