// The images readers won't see. Web draws a placeholder where the author put a picture whose address the web page
// refuses (`safePageUrl`). Where an accepted address doesn't load, or is http://, which a secure page blocks, the
// browser draws a broken image with its alt text, or nothing when there is none. The Proof lists each as a problem on
// Web, saying what readers see instead, with the field that fixes it.
// Blocks, their child and content slots, problems and the lists that hold them are read as own enumerable data only:
// a getter never runs, a hidden or inherited key, a hole or Array.prototype gives nothing, and each object is read
// once per call, so a proxy cannot answer two ways. The image rules get records with no prototype. No member a page
// could replace on a prototype or a global is leaned on: each is taken once, at load.
import { figureSource } from './bound-display.js';
import { imageName, isImageBlock } from './image-name.js';
import { isList, ownData, ownItems, ownLength } from './own-data.js';
import { safePageUrl } from './page-url.js';
import { withoutStop } from './short-label.js';

const SavedMap = Map;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;
const apply = Reflect.apply;
const hasOwn = Object.hasOwn;
const defineProperty = Object.defineProperty;
const trim = String.prototype.trim;

/** @typedef {{ blockId: string, message: string, fix: 'src' }} ImageProblem */
/** @typedef {Map<unknown, Record<string, unknown> | null>} Reads */

const WHY = {
  __proto__: null,
  refused: () => 'has an address the web page can’t use. Readers won’t see the picture.',
  failed: (/** @type {string} */ seen) => `didn’t load. Readers will see ${seen}.`,
  http: (/** @type {string} */ seen) => `has an http:// address, which secure pages block. Readers may see ${seen}.`,
};

/** Sets `key` past any setter. @param {object} on @param {PropertyKey} key @param {unknown} value */
function put(on, key, value) {
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** A record's own data, read once per call; a list or any other value has none ({}), one a trap makes unreadable
 * is null. @param {Reads} reads @param {unknown} value @returns {Record<string, unknown> | null} */
function recordOf(reads, value) {
  if (value === null || typeof value !== 'object') return ownData(0);
  if (apply(mapHas, reads, [value])) return apply(mapGet, reads, [value]);
  const data = isList(value) ? ownData(0) : ownData(value);
  apply(mapSet, reads, [value, data]);
  return data;
}

/** The block as the image rules read it, its child and content slots records with no prototype, and the block as
 * `figureSource` reads it, a string content kept as the bare source it is.
 * @param {Reads} reads @param {unknown} value */
function viewsOf(reads, value) {
  const block = recordOf(reads, value) ?? ownData(0);
  const child = recordOf(reads, block.child) ?? ownData(0), content = recordOf(reads, block.content) ?? ownData(0);
  const raw = block.content, slot = raw !== null && typeof raw === 'object' && !isList(raw);
  const named = { __proto__: null, type: block.type, id: block.id, label: block.label, alt: block.alt,
    caption: block.caption, text: block.text, decorative: block.decorative, child, content };
  const drawn = { __proto__: null, src: block.src, child, content: slot ? content : raw };
  return { named, drawn };
}

/** The problem for a block's image view.
 * @param {Record<string, any>} image @param {unknown} why @returns {ImageProblem[]} */
function problemOf(image, why) {
  if (typeof why !== 'string' || !hasOwn(WHY, why) || !isImageBlock(image) || typeof image.id !== 'string'
    || !apply(trim, image.id, [])) return [];
  const name = withoutStop(imageName(image, ''));
  // What a browser draws for an <img> that fails: its alt text beside a broken-image icon, or nothing for alt="".
  const alt = typeof image.alt === 'string' && apply(trim, image.alt, []);
  const seen = alt ? 'a broken image with its description' : 'an empty space';
  /** @type {ImageProblem[]} */ const out = [];
  put(out, 0, { blockId: image.id, message: `${name ? `Image “${name}”` : 'An image'} ${WHY[why](seen)}`,
    fix: 'src' });
  return out;
}

/**
 * An image block with an id as a problem on Web: a plain sentence naming it and why readers won't see it, and `src`,
 * its Image URL field. Without an id, or for a `why` that is not one of its own, none. Never throws.
 * @param {unknown} block @param {keyof typeof WHY} why @returns {ImageProblem[]}
 */
export function imageProblem(block, why) {
  try {
    return problemOf(viewsOf(new SavedMap(), block).named, why);
  } catch { return []; }
}

/** A list's own length and its own items below it, as [index, item] pairs, or null when it is no readable list.
 * @param {unknown} list @returns {{ length: number, items: [number, unknown][] } | null} */
function itemsOf(list) {
  const length = ownLength(list);
  if (length < 0) return null;
  const all = ownItems(list);
  /** @type {[number, unknown][]} */ const items = [];
  for (let i = 0; i < all.length && all[i][0] < length; i++) put(items, i, all[i]);
  return { length, items };
}

/**
 * Each image block with an id whose address the web page can't use, in page order. Never throws.
 * @param {readonly unknown[]} blocks @returns {ImageProblem[]}
 */
export function refusedImagesIn(blocks) {
  /** @type {ImageProblem[]} */ const out = [];
  try {
    const items = itemsOf(blocks)?.items ?? [], reads = /** @type {Reads} */ (new SavedMap());
    for (let i = 0; i < items.length; i++) {
      const { named, drawn } = viewsOf(reads, items[i][1]);
      const source = isImageBlock(named) ? figureSource(/** @type {any} */ (drawn)) : undefined;
      const found = source && !safePageUrl(source, true) ? problemOf(named, 'refused') : [];
      if (found.length) put(out, out.length, found[0]);
    }
    return out;
  } catch { return []; }
}

/**
 * `problems` in the order of the blocks they name, or as they came when a trap makes a problem or a block
 * unreadable or `blocks` is no readable list. None when `problems` is not a list of own items. Never throws.
 * @template {{ blockId: string }} P @param {readonly P[]} problems @param {readonly unknown[]} blocks @returns {P[]}
 */
export function inPageOrder(problems, blocks) {
  /** @type {P[]} */ const list = [];
  try {
    const all = itemsOf(problems);
    if (all === null || all.items.length !== all.length) return [];
    for (let i = 0; i < all.length; i++) {
      if (all.items[i][0] !== i) return [];
      put(list, i, all.items[i][1]);
    }
  } catch { return []; }
  try {
    const pages = itemsOf(blocks), reads = /** @type {Reads} */ (new SavedMap()), at = new SavedMap();
    if (pages === null) return list;
    for (let i = 0; i < pages.items.length; i++) {
      const data = recordOf(reads, pages.items[i][1]);
      if (data === null) return list;
      // An item that is no record (a primitive, a list) has no id, so it is found as `undefined`, as before.
      apply(mapSet, at, [data.id, pages.items[i][0]]);
    }
    /** @type {number[]} */ const rank = [];
    for (let i = 0; i < list.length; i++) {
      const data = recordOf(reads, list[i]);
      if (data === null) return list;
      const id = data.blockId, has = apply(mapHas, at, [id]);
      put(rank, i, has ? apply(mapGet, at, [id]) : pages.length);
    }
    // A stable insertion sort by rank, on fresh arrays: no Array.prototype.sort a page could replace.
    /** @type {P[]} */ const sorted = [];
    /** @type {number[]} */ const ranks = [];
    for (let i = 0; i < list.length; i++) {
      let j = i;
      while (j > 0 && ranks[j - 1] > rank[i]) {
        put(sorted, j, sorted[j - 1]);
        put(ranks, j, ranks[j - 1]);
        j--;
      }
      put(sorted, j, list[i]);
      put(ranks, j, rank[i]);
    }
    return sorted;
  } catch { return list; }
}
