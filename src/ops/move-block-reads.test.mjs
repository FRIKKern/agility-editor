import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyMoveBlock } from './move-block.js';
import { OpRefused } from './place.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, assign = Object.assign, create = Object.create;
const hasOwn = Object.hasOwn, ProxyCtor = Proxy;
/** A descriptor with no prototype, so a planted `get` or `set` cannot join it. @param {PropertyDescriptor} fields
 * @returns {PropertyDescriptor} */
const entry = (fields) => assign(create(null), fields);
/** @returns {any} */
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'a', type: 'heading', heading: 'Reading order' }, { id: 'b', type: 'divider' }, { id: 'c', type: 'divider' },
], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } } }, relations: [] } });
const op = (/** @type {object} */ more = {}) => ({ op: 'move-block', id: 'a', to: 2, ...more });
const ids = (/** @type {any} */ moved) => moved.section.blocks.map((/** @type {any} */ block) => block.id);

/** Runs `body` with `fields` (descriptors) on `target`, then puts back what they replaced.
 * @param {any} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = ownKeys(fields), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = describe(target, names[i]);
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

/** What `run` throws. @param {() => unknown} run @returns {any} */
function thrown(run) {
  try { run(); } catch (error) { return error; }
  return undefined;
}

/** The refusal `run` throws (or `run` when it is one already thrown), checked as an OpRefused with own fields.
 * @param {(() => unknown) | Error} run */
function refusal(run) {
  const caught = typeof run === 'function' ? thrown(run) : run;
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  equal(caught.name, 'OpRefused');
  return caught.code;
}

test('a section id, a block id or a list item planted on a prototype is not read as the section\'s own', () => {
  planted(Object.prototype, { id: { value: 's1', writable: true } }, () => {
    const bare = section();
    delete bare.id;
    equal(refusal(() => applyMoveBlock(bare, op())), 'section');
    const nameless = section();
    delete nameless.blocks[1].id;
    equal(refusal(() => applyMoveBlock(nameless, op())), 'blocks');
  });
  planted(Object.prototype, { blocks: { value: section().blocks, writable: true } }, () => {
    const bare = section();
    delete bare.blocks;
    equal(refusal(() => applyMoveBlock(bare, op())), 'section');
  });
  planted(Array.prototype, { 1: { value: { id: 'b', type: 'divider' }, writable: true } }, () => {
    const holey = section();
    delete holey.blocks[1];
    equal(refusal(() => applyMoveBlock(holey, op())), 'blocks');
  });
  planted(Object.prototype, { section: { value: 'elsewhere', writable: true } }, () => {
    const moved = applyMoveBlock(section(), op());
    deepEqual(ids(moved), ['b', 'c', 'a']);
    deepEqual(moved.inverse, { op: 'move-block', id: 'a', to: 0 });
  });
});

test('getters on the op, the section and its blocks are never called', () => {
  let calls = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { calls += 1; return value; }, enumerable: true });
  const sly = op();
  define(sly, 'to', getter(1));
  equal(refusal(() => applyMoveBlock(section(), sly)), 'to');
  const aimed = op();
  define(aimed, 'section', getter('s1'));
  equal(refusal(() => applyMoveBlock(section(), aimed)), 'section');
  const hidden = section();
  define(hidden, 'id', getter('s1'));
  equal(refusal(() => applyMoveBlock(hidden, op())), 'section');
  const masked = section();
  define(masked.blocks[2], 'id', getter('c'));
  equal(refusal(() => applyMoveBlock(masked, op())), 'blocks');
  const late = section();
  define(late, 'layout', getter(undefined));
  equal(refusal(() => applyMoveBlock(late, op())), 'section');
  equal(calls, 0);
});

test('hostile and revoked proxies come back as refusals, never as their own errors', () => {
  const trap = () => { throw new Error('a trap ran'); };
  const gone = ProxyCtor.revocable(op(), {});
  gone.revoke();
  equal(refusal(() => applyMoveBlock(section(), gone.proxy)), 'op');
  equal(refusal(() => applyMoveBlock(new ProxyCtor(section(), { getPrototypeOf: trap }), op())), 'section');
  equal(refusal(() => applyMoveBlock(section(), new ProxyCtor(op(), { getOwnPropertyDescriptor: trap }))), 'op');
  const list = ProxyCtor.revocable([], {});
  list.revoke();
  equal(refusal(() => applyMoveBlock({ ...section(), blocks: list.proxy }, op())), 'section');
  const loud = { ...section(), blocks: new ProxyCtor(section().blocks, { getOwnPropertyDescriptor: trap }) };
  equal(refusal(() => applyMoveBlock(loud, op())), 'section');
  const keyless = new ProxyCtor(section(), { ownKeys: trap });
  equal(refusal(() => applyMoveBlock(keyless, op())), 'section');
  const block = new ProxyCtor({ id: 'b', type: 'divider' }, { get: trap });
  const quiet = applyMoveBlock({ ...section(), blocks: [section().blocks[0], block] }, op({ to: 1 }));
  equal(quiet.section.blocks[0], block);
});

test('replaced built-ins after load change neither the move nor a refusal', () => {
  /** @type {any[]} */ const got = [];
  const fake = { value: () => { throw new Error('a replaced built-in ran'); }, writable: true };
  const lies = { some: fake, splice: fake, findIndex: fake, findLastIndex: fake };
  planted(Array.prototype, lies, () => {
    planted(String.prototype, { trim: fake }, () => {
      planted(Reflect, { apply: fake, construct: fake, getOwnPropertyDescriptor: fake, defineProperty: fake,
        ownKeys: fake, getPrototypeOf: fake }, () => {
        planted(Object, { hasOwn: fake, getPrototypeOf: fake }, () => {
          planted(globalThis, { Error: fake }, () => {
            got.push(thrown(() => got.push(applyMoveBlock(section(), op({ section: 's1' })))));
            planted(Array.prototype, { map: fake, [Symbol.iterator]: fake }, () => {
              planted(Array, { isArray: fake }, () => {
                planted(Number, { isInteger: fake }, () => {
                  got.push(thrown(() => applyMoveBlock(section(), op({ to: 1.5 }))),
                    thrown(() => applyMoveBlock(section(), op({ section: 's2' }))),
                    thrown(() => applyMoveBlock(section(), op({ id: 'missing' }))));
                });
              });
            });
          });
        });
      });
    });
  });
  const [moved, none, to, other, missing] = got;
  equal(none, undefined);
  deepEqual(ids(moved), ['b', 'c', 'a']);
  deepEqual(validateSection(moved.section), []);
  deepEqual(moved.inverse, { op: 'move-block', section: 's1', id: 'a', to: 0 });
  deepEqual([refusal(to), refusal(other), refusal(missing)], ['to', 'section', 'block']);
});
