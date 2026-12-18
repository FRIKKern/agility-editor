// The canvas and its blocks are read once per call, through members no planted prototype key supplies: no getter,
// setter, trap or replaced built-in decides a block, a target or a note, and a canvas that cannot be read gives none.
import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasBlocks, drawnBlocks, isRovingKey, rovingTarget, syncRoving } from './roving.js';

const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const BLOCK = '[data-slot="agility-block"]';

/** @typedef {{ childNodes: unknown[], parentNode: Fake | null, parentElement: Fake | null, textContent: string,
 *   ownerDocument: unknown, matches: (sel: string) => boolean, getAttribute: (name: string) => string | null,
 *   hasAttribute: (name: string) => boolean, setAttribute: (name: string, value: unknown) => void,
 *   contains: (other: unknown) => boolean, append: (kid: Fake) => void, remove: () => void }} Fake */

/** @param {unknown[]} list @param {number} i @param {unknown} value */
const slot = (list, i, value) => define(list, i, { value, writable: true, enumerable: true, configurable: true });

/** A DOM stand-in: only what roving.js uses, written so no built-in or prototype key runs while it is called.
 * @param {unknown} doc @param {Record<string, string>} attrs @returns {Fake} */
function element(doc, attrs) {
  /** @type {Record<string, string>} */ const at = Object.create(null);
  const keys = Object.keys(attrs);
  for (let i = 0; i < keys.length; i++) at[keys[i]] = attrs[keys[i]];
  /** @type {Fake} */ const node = {
    childNodes: [], parentNode: null, parentElement: null, textContent: '', ownerDocument: doc,
    matches(sel) { return sel === BLOCK && at['data-slot'] === 'agility-block'; },
    getAttribute(name) { return name in at ? at[name] : null; },
    hasAttribute(name) { return name in at; },
    setAttribute(name, value) { at[name] = `${value}`; },
    contains(other) { return other === node; },
    append(kid) { slot(node.childNodes, node.childNodes.length, kid); kid.parentNode = kid.parentElement = node; },
    remove() {
      const list = /** @type {Fake} */ (node.parentNode).childNodes, n = list.length;
      let i = 0;
      while (list[i] !== node) i++;
      for (; i < n - 1; i++) list[i] = list[i + 1];
      list.length = n - 1;
    },
  };
  return node;
}

/** A canvas of blocks with [rowStart, colStart, rowEnd, colEnd] areas, in the page's order, and a text node.
 * @param {Record<string, number[]>} areas */
function canvasOf(areas) {
  const doc = { activeElement: null, createElement: () => element(doc, {}) };
  const main = element(doc, {}), canvas = element(doc, { 'data-cols': '24' });
  /** @type {Record<string, Fake>} */ const blocks = {};
  for (const id of Object.keys(areas)) {
    blocks[id] = element(doc, { 'data-slot': 'agility-block', 'data-block-id': id, 'data-area': `${areas[id]}`,
      'data-arrangeable': '', 'aria-selected': 'false' });
    canvas.append(blocks[id]);
  }
  slot(canvas.childNodes, canvas.childNodes.length, { nodeType: 3 });
  main.append(canvas);
  return { doc, canvas, blocks, main };
}

const PAGE = { a: [1, 1, 2, 5], b: [2, 1, 3, 5] };
/** @param {unknown} canvas @param {unknown} block @param {string} key */
const target = (canvas, block, key) => rovingTarget(/** @type {never} */ (canvas), /** @type {never} */ (block), key);
/** @param {unknown} canvas */
const sync = (canvas) => syncRoving(/** @type {never} */ (canvas));
/** @param {unknown} canvas */
const ids = (canvas) => canvasBlocks(/** @type {never} */ (canvas)).length;
/** @param {Fake} node @param {string} name */
const attr = (node, name) => node.getAttribute(name);

/** Runs `run` with each [proto, key, descriptor] planted, and puts back what was there whatever happens.
 * @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => void} run */
function planted(plants, run) {
  const had = plants.map((plant) => describe(plant[0], plant[1])), n = plants.length;
  let i = 0;
  try {
    for (; i < n; i++) define(plants[i][0], plants[i][1], { ...plants[i][2], configurable: true });
    run();
  } finally {
    for (i = n - 1; i >= 0; i--) {
      remove(plants[i][0], plants[i][1]);
      if (had[i]) define(plants[i][0], plants[i][1], /** @type {PropertyDescriptor} */ (had[i]));
    }
  }
}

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
  assert.deepEqual([attr(blocks.a, 'tabindex'), attr(blocks.b, 'tabindex')], ['0', '-1']);
  const box = /** @type {Fake} */ (main.childNodes[1]), notes = /** @type {Fake[]} */ (box.childNodes);
  assert.deepEqual([notes.length, notes[0].textContent, notes[1].textContent], [2, '1 of 2', '2 of 2']);
  assert.equal(attr(blocks.b, 'aria-describedby'), attr(notes[1], 'id'));
});

/** A proxy over `target` that counts each read of a key, by any trap; a value read through `swap` changes on the
 * second read, so a second read would see a different answer. @param {object} target
 * @param {Map<string, number>} reads @param {Record<string, unknown>} [swap] */
function counted(target, reads, swap = {}) {
  const tick = (/** @type {PropertyKey} */ key) => {
    const seen = (reads.get(String(key)) ?? 0) + 1;
    reads.set(String(key), seen);
    return seen;
  };
  return new Proxy(target, {
    get(t, key, r) { tick(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) {
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      if (tick(key) > 1 && entry && Object.hasOwn(swap, key)) return { ...entry, value: swap[String(key)] };
      return entry;
    },
  });
}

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
