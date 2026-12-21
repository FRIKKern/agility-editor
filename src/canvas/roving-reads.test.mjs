// The canvas and its blocks are read once per call, through members no planted prototype key supplies: no getter,
// setter, trap or replaced built-in decides a block, a target or a note, and a canvas that cannot be read gives none.
import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasBlocks, drawnBlocks, isRovingKey } from './roving.js';
/** @typedef {import('./roving-harness.mjs').Fake} Fake */
import { attr, canvasOf, counted, ids, PAGE, planted, sync, target } from './roving-harness.mjs';

test('a key planted on Object.prototype or Array.prototype makes no block, target or note, and no setter runs', () => {
  const { canvas, blocks, main } = canvasOf(PAGE), PLANT = { planted: true };
  let set = '';
  /** @param {string} key @returns {PropertyDescriptor} */
  const setter = (key) => ({ set() { set += ` ${key}`; } });
  /** @type {Record<number, unknown>} */ const got = Object.create(null);
  planted([
    [Object.prototype, 'matches', { value: () => true }], [Object.prototype, 'getAttribute', { value: () => '' }],
    [Object.prototype, '-1', { value: PLANT }], [Array.prototype, '2', { value: PLANT }],
    ...['tabIndex', 'id', 'node', 'area', 'attr'].map((key) => [Object.prototype, key, setter(key)]),
    ...['0', '1', '3'].map((key) => [Array.prototype, key, setter(`[${key}]`)]),
  ].map((plant) => /** @type {[object, PropertyKey, PropertyDescriptor]} */ (plant)), () => {
    got[0] = ids(canvas);
    got[1] = target(canvas, blocks.a, 'ArrowUp');
    got[2] = target(canvas, blocks.b, 'ArrowDown');
    got[3] = isRovingKey('__proto__') || isRovingKey('toString');
    sync(canvas);
  });
  assert.deepEqual([got[0], got[1], got[2], got[3]], [2, null, null, false]);
  assert.equal(set, '');
  assert.equal(Array.prototype.length, 0, 'the planted indexes leave no length behind');
  assert.deepEqual([attr(blocks.a, 'tabindex'), attr(blocks.b, 'tabindex')], ['0', '-1']);
  const box = /** @type {Fake} */ (main.childNodes[1]), notes = /** @type {Fake[]} */ (box.childNodes);
  assert.deepEqual([notes.length, notes[0].textContent, notes[1].textContent], [2, '1 of 2', '2 of 2']);
  assert.equal(attr(blocks.b, 'aria-describedby'), attr(notes[1], 'id'));
});

test('the canvas, its list and each block are read once per call, through a stateful proxy', () => {
  const { canvas, blocks } = canvasOf(PAGE);
  /** @param {(read: unknown, a: unknown) => unknown} call */
  const reading = (call) => {
    const canvasReads = new Map(), listReads = new Map(), aReads = new Map();
    const a = counted(blocks.a, aReads);
    const list = counted({ length: 2, 0: a, 1: blocks.b }, listReads, { length: 3, 0: blocks.b, 1: a });
    const read = counted({ ...canvas, childNodes: list }, canvasReads, { childNodes: [] });
    /** @type {unknown} */ let got;
    assert.doesNotThrow(() => { got = call(read, a); });
    return { got, reads: [...canvasReads.values(), ...listReads.values(), ...aReads.values()], canvasReads, aReads };
  };
  const moved = reading((read, a) => target(read, a, 'ArrowDown'));
  assert.equal(moved.got, blocks.b);
  const synced = reading((read) => sync(read));
  assert.equal(attr(blocks.a, 'tabindex'), '0');
  for (const { reads } of [moved, synced]) assert.deepEqual(reads.filter((seen) => seen !== 1), []);
  const keys = (/** @type {Map<string, number>} */ reads) => [...reads.keys()].sort();
  assert.deepEqual(keys(synced.canvasReads),
    ['childNodes', 'getAttribute', 'ownerDocument', 'parentElement', 'parentNode']);
  assert.deepEqual(keys(synced.aReads), ['contains', 'getAttribute', 'hasAttribute', 'matches', 'setAttribute']);
});

test('a revoked or throwing canvas or block gives no block, target or change, and what it threw is left alone', () => {
  const { proxy: gone, revoke } = Proxy.revocable({}, {});
  revoke();
  let touched = 0;
  const thrown = new Proxy({}, { get() { touched++; }, getPrototypeOf() { touched++; return null; },
    has() { touched++; return false; }, ownKeys() { touched++; return []; } });
  const trap = () => { throw thrown; };
  const throwing = new Proxy({}, { get: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap, has: trap });
  const { canvas, blocks } = canvasOf(PAGE);
  canvas.childNodes[1] = gone;
  for (const bad of [gone, throwing, canvas]) {
    assert.doesNotThrow(() => sync(bad));
    assert.equal(target(bad, blocks.a, 'ArrowDown'), null);
    const none = canvasBlocks(/** @type {never} */ (bad)), drawn = drawnBlocks(/** @type {never} */ (bad));
    assert.deepEqual([Array.isArray(none), none.length, Array.isArray(drawn), drawn.length], [true, 0, true, 0]);
  }
  assert.equal(attr(blocks.a, 'tabindex'), null);
  assert.equal(touched, 0);
});

test('built-ins replaced after load decide nothing', () => {
  const { canvas, blocks, doc } = canvasOf(PAGE);
  doc.activeElement = /** @type {never} */ (blocks.b);
  /** @type {string[]} */ const ran = [];
  /** @param {string} name */
  const fake = (name) => ({ value() { ran[ran.length] = name; throw new Error(name); }, writable: true });
  const array = ['sort', 'map', 'filter', 'find', 'forEach', 'indexOf', 'at', 'push', 'splice'];
  /** @type {unknown[]} */ const got = [];
  planted([
    ...array.map((key) => [Array.prototype, key, fake(key)]), [Array.prototype, Symbol.iterator, fake('iterator')],
    [Set.prototype, 'has', fake('Set#has')], [WeakMap.prototype, 'get', fake('WeakMap#get')],
    [WeakMap.prototype, 'set', fake('WeakMap#set')], [String.prototype, 'split', fake('split')],
    [String.prototype, 'charCodeAt', fake('charCodeAt')], [String.prototype, 'slice', fake('slice')],
    [globalThis, 'Number', fake('Number')], [globalThis, 'Boolean', fake('Boolean')],
    [Number, 'isInteger', fake('isInteger')], [Object, 'hasOwn', fake('hasOwn')], [Object, 'freeze', fake('freeze')],
    ...['apply', 'construct', 'defineProperty', 'getOwnPropertyDescriptor', 'getPrototypeOf']
      .map((key) => [Reflect, key, fake(`Reflect.${key}`)]),
  ].map((plant) => /** @type {[object, PropertyKey, PropertyDescriptor]} */ (plant)), () => {
    got[0] = isRovingKey('Home');
    got[1] = target(canvas, blocks.a, 'ArrowDown');
    got[2] = target(canvas, blocks.b, 'Home');
    got[3] = ids(canvas);
    sync(canvas);
  });
  assert.deepEqual(ran, []);
  assert.deepEqual(got, [true, blocks.b, blocks.a, 2]);
  assert.deepEqual([attr(blocks.a, 'tabindex'), attr(blocks.b, 'tabindex')], ['-1', '0']);
  assert.equal(attr(blocks.b, 'aria-keyshortcuts')?.endsWith('Shift+F2'), true);
});

test('the document, the note box and each note are looked up once per call', () => {
  const { canvas, doc } = canvasOf(PAGE);
  const docReads = new Map(), make = doc.createElement;
  /** @type {Map<string, number>[]} */ const made = [];
  doc.createElement = () => {
    const reads = new Map();
    made[made.length] = reads;
    return /** @type {never} */ (counted(make(), reads));
  };
  canvas.ownerDocument = counted(doc, docReads);
  for (let call = 0; call < 2; call++) { // made, then kept
    docReads.clear();
    for (const reads of made) reads.clear();
    sync(canvas);
    assert.equal(docReads.get('createElement'), 1);
    for (const reads of made) assert.deepEqual([...reads].filter((seen) => seen[1] !== 1), []);
  }
  assert.equal(made.length, 3, 'one box and two notes, made once');
  assert.deepEqual([...made[0].keys()].sort(), ['append', 'childNodes', 'parentNode', 'setAttribute']);
});

test('a block that cannot be read changes nothing on the page, not even the blocks read before it', () => {
  const { canvas, blocks, main } = canvasOf(PAGE);
  /** @param {string | symbol} key */
  const check = (key) => { if (key === 'hasAttribute') throw new Error('trap'); };
  canvas.childNodes[1] = new Proxy(blocks.b, {
    get(t, key, r) { check(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { check(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  assert.doesNotThrow(() => sync(canvas));
  assert.deepEqual([attr(blocks.a, 'tabindex'), attr(blocks.b, 'tabindex'), main.childNodes.length], [null, null, 1]);
});

test('article flow walks the page order, a free grid the drawn order, and a long list sorts stably', () => {
  const { canvas, blocks, main } = canvasOf({ a: [3, 1, 4, 5], b: [1, 1, 2, 5], c: [1, 1, 2, 5] });
  const place = (/** @type {Fake} */ block) => {
    const notes = /** @type {Fake[]} */ (/** @type {Fake} */ (main.childNodes[1]).childNodes);
    return notes.find((note) => attr(note, 'id') === attr(block, 'aria-describedby'))?.textContent;
  };
  const walk = () => [target(canvas, blocks.b, 'ArrowDown'), target(canvas, blocks.a, 'Home'),
    target(canvas, blocks.c, 'End')];
  sync(canvas);
  assert.deepEqual(walk(), [blocks.c, blocks.b, blocks.a]);
  assert.deepEqual([place(blocks.a), place(blocks.b), place(blocks.c)], ['3 of 3', '1 of 3', '2 of 3']);
  canvas.setAttribute('data-article-flow', '');
  sync(canvas);
  assert.deepEqual(walk(), [blocks.c, null, null]);
  assert.deepEqual([place(blocks.a), place(blocks.b), place(blocks.c)], ['1 of 3', '2 of 3', '3 of 3']);
  assert.deepEqual(drawnBlocks(/** @type {never} */ (canvas)), [blocks.b, blocks.c, blocks.a]);
  /** @type {Record<string, number[]>} */ const many = {};
  const n = 4000;
  for (let i = 0; i < n; i++) many[`k${i}`] = [n - (i >> 1), 1, n - (i >> 1) + 1, 5];
  const long = canvasOf(many), want = [];
  for (let i = n - 2; i >= 0; i -= 2) want.push(long.blocks[`k${i}`], long.blocks[`k${i + 1}`]);
  assert.deepEqual(drawnBlocks(/** @type {never} */ (long.canvas)), want);
});
