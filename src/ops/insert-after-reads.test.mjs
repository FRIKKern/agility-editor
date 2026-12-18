// insert-after reads the op, the section and the block as own data, each once, through built-ins saved at load:
// a getter, a hostile or revoked proxy, a polluted prototype or a replaced built-in changes neither the result nor
// the refusal, and only an OpRefused ever leaves it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyInsertAfter } from './insert-after.js';
import { OpRefused } from './place.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, assign = Object.assign, create = Object.create;
const hasOwn = Object.hasOwn, ProxyCtor = Proxy, stringify = JSON.stringify;
/** A descriptor with no prototype, so a planted `get` or `set` cannot join it. @param {PropertyDescriptor} fields
 * @returns {PropertyDescriptor} */
const entry = (fields) => assign(create(null), fields);
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: string, section?: unknown, afterId: string, block: Record<string, unknown> }} Op */
/** @returns {Op} */
const op = () => ({ op: 'insert-after', section: 's1', afterId: 'h1', block: { id: 'b9', type: 'divider' } });
/** @returns {Section} */
const page = () => createM1Page();
const EXPECTED = stringify(applyInsertAfter(page(), op()));
const NOT_A_SECTION = { code: 'section', message: 'expected a section with a list of blocks' };
const BLOCK = { code: 'block', message: 'insert-after adds one block that has an id and a type' };

/** Runs `body` with `fields` (descriptors) on `target`, then puts back what they replaced.
 * @param {object} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = ownKeys(fields), before = names.map((name) => describe(target, name));
  try {
    for (let i = 0; i < names.length; i += 1) define(target, names[i], entry({ configurable: true,
      ...fields[names[i]] }));
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      const was = before[i];
      if (was) define(target, names[i], entry(was));
      else remove(target, names[i]);
    }
  }
}

/** What `run` throws. @param {() => unknown} run @returns {unknown} */
function thrown(run) {
  try { run(); } catch (error) { return error; }
  return undefined;
}

/** The refusal `run` throws (or `run` itself when it is one), checked as an OpRefused with own data fields.
 * @param {unknown} run */
function refusal(run) {
  const caught = typeof run === 'function' ? thrown(/** @type {() => unknown} */ (run)) : run;
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  equal(caught.name, 'OpRefused');
  return { code: caught.code, message: caught.message };
}

test('keys planted on Object.prototype are not read as the op\'s, the section\'s or the block\'s own', () => {
  planted(Object.prototype, { op: { value: 'insert-after', writable: true } }, () => {
    deepEqual(refusal(() => applyInsertAfter(page(), { block: {} })),
      { code: 'op', message: 'expected a insert-after op' });
  });
  planted(Object.prototype, { blocks: { value: [], writable: true } }, () => {
    const listless = /** @type {Section} */ (/** @type {unknown} */ ({ id: 's1' }));
    deepEqual(refusal(() => applyInsertAfter(listless, op())), NOT_A_SECTION);
  });
  planted(Object.prototype, { type: { value: 'divider', writable: true } }, () => {
    deepEqual(refusal(() => applyInsertAfter(page(), { ...op(), block: { id: 'b9' } })), BLOCK);
  });
});

test('getters on the op, the section, its blocks and the new block are never called', () => {
  let calls = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { calls += 1; return value; }, enumerable: true });
  const sly = op();
  define(sly, 'op', getter('insert-after'));
  deepEqual(refusal(() => applyInsertAfter(page(), sly)), { code: 'op', message: 'expected a insert-after op' });
  const bare = page();
  define(bare, 'blocks', getter(page().blocks));
  deepEqual(refusal(() => applyInsertAfter(bare, op())), NOT_A_SECTION);
  const aimed = op();
  define(aimed, 'section', getter('s1'));
  deepEqual(refusal(() => applyInsertAfter(page(), aimed)),
    { code: 'section', message: 'the op names its section through an accessor' });
  const after = op();
  define(after, 'afterId', getter('h1'));
  deepEqual(refusal(() => applyInsertAfter(page(), after)),
    { code: 'block', message: 'an accessor is not a block of this section' });
  const block = op();
  define(block.block, 'id', getter('b9'));
  deepEqual(refusal(() => applyInsertAfter(page(), block)), BLOCK);
  const inner = page();
  define(inner.blocks[0], 'id', getter('h1'));
  deepEqual(refusal(() => applyInsertAfter(inner, op())), NOT_A_SECTION);
  equal(calls, 0);
});

test('hostile and revoked proxies come back as refusals, never as their own errors', () => {
  const trap = () => { throw new Error('a trap ran'); };
  deepEqual(refusal(() => applyInsertAfter(new ProxyCtor(page(), { ownKeys: trap }), op())), NOT_A_SECTION);
  deepEqual(refusal(() => applyInsertAfter(page(), new ProxyCtor(op(), { getOwnPropertyDescriptor: trap }))),
    { code: 'op', message: 'expected a insert-after op' });
  const gone = ProxyCtor.revocable(op(), {});
  gone.revoke();
  deepEqual(refusal(() => applyInsertAfter(page(), gone.proxy)), { code: 'op', message: 'expected a insert-after op' });
  const list = ProxyCtor.revocable([], {});
  list.revoke();
  deepEqual(refusal(() => applyInsertAfter({ ...page(), blocks: list.proxy }, op())), NOT_A_SECTION);
  const loud = { ...op(), block: new ProxyCtor({ id: 'b9', type: 'divider' }, { get: trap }) };
  equal(stringify(applyInsertAfter(page(), loud)), EXPECTED);
});

test('a get trap never runs: each field is read once, from its own descriptor', () => {
  let reads = 0;
  const counted = new ProxyCtor(op(), { get() { throw new Error('get ran'); },
    getOwnPropertyDescriptor(target, key) { reads += 1; return Reflect.getOwnPropertyDescriptor(target, key); } });
  equal(stringify(applyInsertAfter(page(), counted)), EXPECTED);
  equal(reads, 5);
});

test('replaced built-ins after load change neither the result nor a refusal', () => {
  /** @type {unknown[]} */ const got = [];
  const pages = [page(), page(), page()], ops = [op(), op()];
  const fake = { value: () => { throw new Error('a replaced built-in ran'); }, writable: true };
  planted(Array, { isArray: { value: () => true, writable: true } }, () => {
    planted(Array.prototype, { splice: fake, findIndex: fake }, () => {
      planted(Reflect, { apply: fake, construct: fake, getOwnPropertyDescriptor: fake, defineProperty: fake,
        ownKeys: fake, getPrototypeOf: fake }, () => {
        planted(Object, { hasOwn: fake }, () => {
          planted(globalThis, { String: fake, Error: fake, structuredClone: fake, Set: fake }, () => {
            ops[1].section = 7;
            got.push(thrown(() => got.push(stringify(applyInsertAfter(pages[0], ops[0])))),
              thrown(() => applyInsertAfter(pages[1], [])), thrown(() => applyInsertAfter(pages[2], ops[1])));
          });
        });
      });
    });
  });
  equal(got[0], EXPECTED);
  equal(got[1], undefined);
  deepEqual(refusal(got[2]), { code: 'op', message: 'expected a insert-after op' });
  deepEqual(refusal(got[3]), { code: 'section', message: 'the op is for section 7, not s1' });
});

test('setters planted on prototypes never run, for the refusal\'s fields or the new block\'s place', () => {
  const trap = { set() { throw new Error('a planted setter ran'); }, get() { return undefined; } };
  /** @type {unknown[]} */ const got = [];
  planted(Object.prototype, { code: trap, findings: trap }, () => {
    planted(Error.prototype, { name: trap }, () => {
      got.push(thrown(() => applyInsertAfter(page(), { ...op(), afterId: 'nope' })));
    });
  });
  // Four blocks become five, so index 4 is the new end: a setter there runs if an item is set, not defined.
  const last = stringify(applyInsertAfter(page(), { ...op(), afterId: 'a1' }));
  let inserted = '', atEnd = '';
  planted(Array.prototype, { 1: trap, 2: trap, 3: trap, 4: trap }, () => {
    inserted = stringify(applyInsertAfter(page(), op()));
    atEnd = stringify(applyInsertAfter(page(), { ...op(), afterId: 'a1' }));
  });
  deepEqual(refusal(got[0]), { code: 'block', message: 'nope is not a block of this section' });
  equal(inserted, EXPECTED);
  equal(atEnd, last);
});

test('the section and block it returns are its own copies, so later edits to the input change nothing', () => {
  const section = page(), given = op();
  const { section: next } = applyInsertAfter(section, given);
  given.block.type = 'changed';
  section.blocks[0].id = 'changed';
  equal(stringify({ section: next, inverse: { op: 'remove-block', section: 's1', id: 'b9' } }), EXPECTED);
});
