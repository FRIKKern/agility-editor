// A DOM stand-in and planting helpers for the roving.js read tests: only what roving.js uses, written so no built-in
// or prototype key runs while roving.js calls it, so proxies can wrap any part of it.
import { canvasBlocks, rovingTarget, syncRoving } from './roving.js';

const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const ARRAY_LENGTH = Array.prototype.length;
const BLOCK = '[data-slot="agility-block"]';

/** @typedef {{ childNodes: unknown[], parentNode: Fake | null, parentElement: Fake | null, textContent: string,
 *   ownerDocument: unknown, matches: (sel: string) => boolean, getAttribute: (name: string) => string | null,
 *   hasAttribute: (name: string) => boolean, setAttribute: (name: string, value: unknown) => void,
 *   contains: (other: unknown) => boolean, append: (kid: Fake) => void, remove: () => void }} Fake */

/** @param {unknown[]} list @param {number} i @param {unknown} value */
export const slot = (list, i, value) => define(list, i, { value, writable: true, enumerable: true,
  configurable: true });

/** A DOM stand-in: only what roving.js uses, written so no built-in or prototype key runs while it is called.
 * @param {unknown} doc @param {Record<string, string>} attrs @returns {Fake} */
export function element(doc, attrs) {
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
    append(kid) {
      slot(node.childNodes, node.childNodes.length, kid);
      define(kid, 'parentNode', { value: node, writable: true, enumerable: true, configurable: true });
      define(kid, 'parentElement', { value: node, writable: true, enumerable: true, configurable: true });
    },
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
export function canvasOf(areas) {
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

export const PAGE = { a: [1, 1, 2, 5], b: [2, 1, 3, 5] };
/** @param {unknown} canvas @param {unknown} block @param {string} key */
export const target = (canvas, block, key) =>
  rovingTarget(/** @type {never} */ (canvas), /** @type {never} */ (block), key);
/** @param {unknown} canvas */
export const sync = (canvas) => syncRoving(/** @type {never} */ (canvas));
/** @param {unknown} canvas */
export const ids = (canvas) => canvasBlocks(/** @type {never} */ (canvas)).length;
/** @param {Fake} node @param {string} name */
export const attr = (node, name) => node.getAttribute(name);

/** Runs `run` with each [proto, key, descriptor] planted, and puts back what was there, Array.prototype's length
 * too (an index planted on it grows it), whatever happens.
 * @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => void} run */
export function planted(plants, run) {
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
    Array.prototype.length = ARRAY_LENGTH;
  }
}

/** A proxy over `target` that counts each read of a key, by any trap; a value read through `swap` changes on the
 * second read, so a second read would see a different answer. @param {object} target
 * @param {Map<string, number>} reads @param {Record<string, unknown>} [swap] */
export function counted(target, reads, swap = {}) {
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

