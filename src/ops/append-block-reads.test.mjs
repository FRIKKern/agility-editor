import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { applyAppendBlock } from './append-block.js';
import { OpRefused } from './place.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, assign = Object.assign, create = Object.create;
const hasOwn = Object.hasOwn, ProxyCtor = Proxy;
/** A descriptor with no prototype, so a planted `get` or `set` cannot join it. @param {PropertyDescriptor} fields
 * @returns {PropertyDescriptor} */
const entry = (fields) => assign(create(null), fields);
const OUTSIDE = 'append-block adds to the document\'s top level, outside this section; '
  + 'send insert-after the section\'s last block instead';
const op = () => ({ op: 'append-block', block: { id: 'b9', type: 'divider' } });
/** @returns {any} */
const section = () => ({ id: 's1', type: 'section', blocks: [{ id: 'b1', type: 'paragraph' }] });

/** Runs `body` with `fields` (descriptors) on `target`, then puts back what they replaced, an array's length too.
 * @param {any} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = ownKeys(fields), before = names.map((name) => describe(target, name));
  const length = describe(Array.prototype, 'length');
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
    if (length) define(Array.prototype, 'length', entry(length));
  }
}

/** What `run` throws. @param {() => unknown} run @returns {any} */
function thrown(run) {
  try { run(); } catch (error) { return error; }
  return undefined;
}

/** The refusal `run` throws, or `run` itself when it is one already thrown, checked as an OpRefused with own data
 * fields. @param {(() => unknown) | Error} run */
function refusal(run) {
  const caught = typeof run === 'function' ? thrown(run) : run;
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  equal(caught.name, 'OpRefused');
  deepEqual(caught.findings, []);
  return { code: caught.code, message: caught.message };
}

test('an op or section id planted on Object.prototype is not read as the op\'s own', () => {
  planted(Object.prototype, { op: { value: 'append-block', writable: true } }, () => {
    deepEqual(refusal(() => applyAppendBlock(section(), { block: {} })),
      { code: 'op', message: 'expected a append-block op' });
  });
  planted(Object.prototype, { section: { value: 'elsewhere', writable: true } }, () => {
    deepEqual(refusal(() => applyAppendBlock(section(), op())), { code: 'append-block', message: OUTSIDE });
  });
});

test('getters on the op and section are never called', () => {
  let calls = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { calls += 1; return value; }, enumerable: true });
  const sly = op();
  define(sly, 'op', getter('append-block'));
  deepEqual(refusal(() => applyAppendBlock(section(), sly)), { code: 'op', message: 'expected a append-block op' });
  const bare = section();
  define(bare, 'blocks', getter([]));
  deepEqual(refusal(() => applyAppendBlock(bare, op())),
    { code: 'section', message: 'expected a section with a list of blocks' });
  const aimed = op();
  define(aimed, 'section', getter('s1'));
  deepEqual(refusal(() => applyAppendBlock(section(), aimed)),
    { code: 'section', message: 'the op names its section through an accessor' });
  const hidden = section();
  define(hidden, 'id', getter('s1'));
  deepEqual(refusal(() => applyAppendBlock(hidden, { ...op(), section: 's1' })),
    { code: 'section', message: 'the section names its id through an accessor' });
  equal(calls, 0);
});

test('hostile and revoked proxies come back as refusals, never as their own errors', () => {
  const trap = () => { throw new Error('get trap ran'); };
  const loud = new ProxyCtor(section(), { get: trap });
  deepEqual(refusal(() => applyAppendBlock(loud, new ProxyCtor(op(), { get: trap }))),
    { code: 'append-block', message: OUTSIDE });
  const gone = ProxyCtor.revocable(op(), {});
  gone.revoke();
  deepEqual(refusal(() => applyAppendBlock(section(), gone.proxy)),
    { code: 'op', message: 'expected a append-block op' });
  const list = ProxyCtor.revocable([], {});
  list.revoke();
  deepEqual(refusal(() => applyAppendBlock({ ...section(), blocks: list.proxy }, op())),
    { code: 'section', message: 'expected a section with a list of blocks' });
  const lying = new ProxyCtor(op(), { getOwnPropertyDescriptor: trap });
  deepEqual(refusal(() => applyAppendBlock(section(), lying)),
    { code: 'op', message: 'expected a append-block op' });
});

test('replaced built-ins after load change nothing', () => {
  /** @type {any[]} */ const got = [];
  const fake = { value: () => { throw new Error('a replaced built-in ran'); }, writable: true };
  planted(Array, { isArray: { value: () => true, writable: true } }, () => {
    planted(Reflect, { apply: fake, construct: fake, getOwnPropertyDescriptor: fake, defineProperty: fake }, () => {
      planted(Object, { hasOwn: fake }, () => {
        planted(globalThis, { String: fake, Error: fake }, () => {
          got.push(thrown(() => applyAppendBlock(section(), op())), thrown(() => applyAppendBlock(section(), [])),
            thrown(() => applyAppendBlock(section(), { ...op(), section: 7 })));
        });
      });
    });
  });
  deepEqual(refusal(got[0]), { code: 'append-block', message: OUTSIDE });
  deepEqual(refusal(got[1]), { code: 'op', message: 'expected a append-block op' });
  deepEqual(refusal(got[2]), { code: 'section', message: 'the op is for section 7, not s1' });
});

test('setters planted on prototypes for the refusal\'s fields never run', () => {
  const trap = { set() { throw new Error('a planted setter ran'); }, get() { return 'planted'; } };
  let caught;
  planted(Object.prototype, { code: trap, findings: trap }, () => {
    planted(Error.prototype, { name: trap }, () => {
      caught = thrown(() => applyAppendBlock(section(), op()));
    });
  });
  deepEqual(refusal(caught), { code: 'append-block', message: OUTSIDE });
});

test('a section the op names that cannot become text is still shown in the refusal', () => {
  const named = { toString() { throw new Error('toString ran'); } };
  deepEqual(refusal(() => applyAppendBlock(section(), { ...op(), section: Symbol('x') })),
    { code: 'section', message: 'the op is for section Symbol(x), not s1' });
  deepEqual(refusal(() => applyAppendBlock(section(), { ...op(), section: named })),
    { code: 'section', message: 'the op is for section an object, not s1' });
  deepEqual(refusal(() => applyAppendBlock({ ...section(), id: () => 's1' }, { ...op(), section: 's1' })),
    { code: 'section', message: 'the op is for section s1, not a function' });
});

test('an object whose typeof is undefined, like a browser\'s legacy all-collection, is shown as an object', () => {
  setFlagsFromString('--allow-natives-syntax');
  /** @type {any} */ const all = new Function('return %GetUndetectable()')();
  equal(typeof all, 'undefined');
  let calls = 0;
  define(all, Symbol.toPrimitive, { get() { calls += 1; throw new Error('toPrimitive ran'); } });
  deepEqual(refusal(() => applyAppendBlock(section(), { ...op(), section: all })),
    { code: 'section', message: 'the op is for section an object, not s1' });
  deepEqual(refusal(() => applyAppendBlock({ ...section(), id: all }, { ...op(), section: 's1' })),
    { code: 'section', message: 'the op is for section s1, not an object' });
  equal(calls, 0);
});
