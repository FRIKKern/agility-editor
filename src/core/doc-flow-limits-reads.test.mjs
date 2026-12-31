import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './doc-flow-read.js';
import * as typed from './doc-flow.js';

/** Each export, taking caller data of any shape, as page code may pass it.
 * @template {(...args: never[]) => unknown} F @param {F} fn */
const loose = (fn) => /** @type {(...args: unknown[]) => ReturnType<F>} */ (/** @type {unknown} */ (fn));
const applyFlowOp = loose(typed.applyFlowOp), clampFlowCursor = loose(typed.clampFlowCursor);
const insertFlowBlock = loose(typed.insertFlowBlock), mergeFlowBlocks = loose(typed.mergeFlowBlocks);
const moveFlowBlock = loose(typed.moveFlowBlock), splitFlowBlockAt = loose(typed.splitFlowBlockAt);
const projectCanvasToDocFlow = loose(typed.projectCanvasToDocFlow);
const projectDocFlowToCanvas = loose(typed.projectDocFlowToCanvas);

/** @typedef {Record<string, unknown> & { area: unknown[] }} Place */
/** @typedef {Record<string, unknown> & { places: Record<string, Place> }} Frame */
/** @typedef {Record<string, unknown> & { blocks: Record<string, unknown>[], layout: Record<string, unknown> & {
 *   frames: Record<string, Frame>, relations: unknown[] } }} Doc */

const fixture = () => /** @type {Doc} */ ({
  type: 'section', id: 'body',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'A😀B' },
    { id: 'title', type: 'heading', heading: 'Title', level: 2 },
    { id: 'end', type: 'text', content: 'End' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places: { intro: { area: [1, 1, 3, 13] } } } },
    relations: [{ rel: 'lead', block: 'intro' }],
  },
});

/** A section whose `count` figure blocks all carry one shared record of `fields` numbers. */
function sharing(count, fields) {
  const shared = {};
  for (let i = 0; i < fields; i++) shared[`k${i}`] = i;
  const doc = fixture();
  for (let i = 0; i < count; i++) doc.blocks.push({ id: `f${i}`, type: 'figure', data: shared });
  return { doc, shared };
}

test('memo hits are charged as a fresh read, so shared data alone pushes a call over its budget', () => {
  const fields = 40000;
  // Fresh keys, descriptors and primitives stay near 2 * fields, well under STEPS; the memo hits are what tip it.
  assert.ok(2 * fields * 3 < STEPS && 2 * fields * 14 > STEPS);
  const described = [];
  const { doc, shared } = sharing(3, fields);
  doc.blocks[3].data = new Proxy(shared, {
    getOwnPropertyDescriptor(t, k) { described.push(k); return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  for (let i = 4; i < doc.blocks.length; i++) doc.blocks[i].data = doc.blocks[3].data;
  projectCanvasToDocFlow(doc);
  assert.equal(described.length, fields);
  for (let round = 0; round < 3; round++) projectCanvasToDocFlow(sharing(3, fields).doc);
  assert.throws(() => projectCanvasToDocFlow(sharing(14, fields).doc), {
    name: 'OpRefused', code: 'section', message: new RegExp(`over ${STEPS} reads`),
  });
  projectCanvasToDocFlow(sharing(3, fields).doc);
});

test('every primitive visit, an explicit undefined included, is charged after the keys', () => {
  const half = Math.floor(STEPS / 2) + 10;
  const doc = fixture();
  doc.blocks[2].refs = new Array(half).fill(undefined);
  assert.throws(() => projectCanvasToDocFlow(doc), { code: 'section', message: /reads/ });
  doc.blocks[2].refs = new Array(1000).fill(0);
  assert.deepEqual(projectCanvasToDocFlow(doc).blocks[2], { ...doc.blocks[2] });
});

/** `leaf` under `levels` single-item lists. */
const nest = (levels, leaf) => {
  let value = leaf;
  for (let i = 0; i < levels; i++) value = [value];
  return value;
};

test('depth is checked on each visit, leaves included, and a memo hit carries the levels below it', () => {
  // The section is depth 0, its block list 1, a block 2, a field 3: a leaf `levels` lists down sits at 3 + levels.
  const at = (levels, leaf) => {
    const doc = fixture();
    doc.blocks[2].data = nest(levels, leaf);
    return doc;
  };
  projectCanvasToDocFlow(at(DEPTH - 3, 1));
  assert.throws(() => projectCanvasToDocFlow(at(DEPTH - 2, 1)), { code: 'section', message: /deep/ });
  assert.throws(() => projectCanvasToDocFlow(at(DEPTH - 2, undefined)), { code: 'section', message: /deep/ });

  const deep = nest(DEPTH - 4, 1), both = fixture();
  both.blocks[2].data = deep;
  both.blocks[2].more = [[deep]];
  assert.throws(() => projectCanvasToDocFlow(both), { message: /deep/ });
  both.blocks[2].more = [deep];
  projectCanvasToDocFlow(both);

  for (const empty of [[], {}]) {
    const doc = at(DEPTH - 3, empty);
    doc.blocks[1].first = empty;
    assert.equal(projectCanvasToDocFlow(doc).blocks.length, 3);
  }
  const cycle = fixture();
  cycle.blocks[2].self = cycle.blocks[2];
  assert.throws(() => projectCanvasToDocFlow(cycle), { code: 'section', message: /deep/ });
});

test('a page that replaces built-ins after load changes no flow edit', () => {
  const doc = fixture(), flow = projectCanvasToDocFlow(doc);
  const cursor = { blockId: 'intro', offset: 2 };
  const run = () => {
    const split = splitFlowBlockAt(flow, cursor, 'part');
    return [
      split, projectDocFlowToCanvas(flow, doc, { reflow: true }), clampFlowCursor(flow, cursor),
      mergeFlowBlocks(split.state, split.cursor), moveFlowBlock(flow, 'end', 0), insertFlowBlock(flow, 1, {
        id: 'new', type: 'text',
      }), applyFlowOp(doc, split.ops[0]),
    ];
  };
  const expected = run(), called = [];
  /** @type {[object, PropertyKey[]][]} */ const targets = [
    [Array.prototype, ['map', 'filter', 'find', 'findIndex', 'some', 'every', 'includes', 'slice', 'toSpliced',
      'splice', 'push', 'at', 'indexOf', Symbol.iterator]],
    [Array, ['isArray', 'from']],
    [Object, ['keys', 'values', 'entries', 'fromEntries', 'hasOwn', 'assign', 'create', 'defineProperty', 'is',
      'getPrototypeOf', 'getOwnPropertyDescriptor']],
    [Reflect, ['apply', 'ownKeys', 'getOwnPropertyDescriptor', 'defineProperty', 'getPrototypeOf', 'construct']],
    [Math, ['min', 'max', 'trunc']], [Number, ['isInteger']],
    [String.prototype, ['slice', 'charCodeAt']], [RegExp.prototype, ['test', 'exec']],
    [WeakMap.prototype, ['get', 'set', 'has']], [Set.prototype, ['has', 'add']], [globalThis, ['structuredClone']],
  ];
  // The loop below uses only what it saved first, so no replaced member runs in it.
  const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, saved = [];
  let got;
  try {
    for (let i = 0; i < targets.length; i++) {
      const holder = targets[i][0], names = targets[i][1];
      for (let k = 0; k < names.length; k++) {
        const name = String(names[k]);
        saved[saved.length] = [holder, names[k], describe(holder, names[k])];
        define(holder, names[k], {
          configurable: true, writable: true, value() { called[called.length] = name; throw new Error(name); },
        });
      }
    }
    got = run();
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) define(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(called, []);
  assert.deepEqual(got, expected);
});
