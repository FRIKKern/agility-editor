// The images readers won't see. Web draws a placeholder where the author put a picture whose address the web page
// refuses (`safePageUrl`). Where an accepted address doesn't load, or is http://, which a secure page blocks, the
// browser draws a broken image with its alt text, or nothing when there is none. The Proof lists each as a problem on
// Web, saying what readers see instead, with the field that fixes it.
// Blocks, their child and content slots, problems and the lists that hold them are read as own enumerable data only:
// a getter never runs, a hidden or inherited key, a hole or Array.prototype gives nothing, and each object is read
// once per call, so a proxy cannot answer two ways. The image rules get records with no prototype. No member a page
// could replace on a prototype or a global is leaned on: each is taken once, at load, and the image's type, name and
// source are read here as isImageBlock, imageName and figureSource read them, with no Array member.
import { hasText } from './block-words.js';
import { isList, ownData } from './own-data.js';
import { safePageUrl } from './page-url.js';
import { shortLabel, withoutStop } from './short-label.js';

const SavedMap = Map;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;
const apply = Reflect.apply;
const hasOwn = Object.hasOwn;
const defineProperty = Object.defineProperty;
const trim = String.prototype.trim;
const isArray = Array.isArray;
const ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor;
const isSafeInteger = Number.isSafeInteger;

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

/** @typedef {{ type: unknown, id: unknown, label: unknown, alt: unknown, caption: unknown, text: unknown, src: unknown,
 *   child: Record<string, unknown>, content: Record<string, unknown>, bare: unknown }} View */

/** The block with its child and content slots as records with no prototype; `bare` is a content that is no record,
 * which figureSource takes as the source itself. @param {Reads} reads @param {unknown} value @returns {View} */
function viewOf(reads, value) {
  const block = recordOf(reads, value) ?? ownData(0);
  const child = recordOf(reads, block.child) ?? ownData(0), content = recordOf(reads, block.content) ?? ownData(0);
  const raw = block.content, slot = raw !== null && typeof raw === 'object' && !isList(raw);
  return { type: block.type, id: block.id, label: block.label, alt: block.alt, caption: block.caption,
    text: block.text, src: block.src, child, content, bare: slot ? undefined : raw };
}

/** isImageBlock: a figure or an image. @param {View} view */
const isImage = (view) => view.type === 'figure' || view.type === 'image';

/** A string with more than spaces. @param {unknown} value @returns {value is string} */
const filled = (value) => typeof value === 'string' && apply(trim, value, []) !== '';

/** figureSource: the block's own `src`, else its child's, else its content record's or bare content.
 * @param {View} view */
function sourceOf(view) {
  const found = [view.src, view.child.src, view.bare === undefined ? view.content.src : view.bare];
  for (let i = 0; i < found.length; i++) if (filled(found[i])) return found[i];
}

/** imageName with no fallback: the label, else an alt (the block's, its content's, its child's), else a caption.
 * @param {View} view */
function nameOf(view) {
  const { child, content } = view;
  const found = [view.label, view.alt ?? content.alt ?? child.alt,
    view.caption ?? view.text ?? child.caption ?? content.caption];
  for (let i = 0; i < found.length; i++) {
    if (hasText(found[i])) return shortLabel(apply(trim, /** @type {string} */ (found[i]), []));
  }
  return '';
}

/** The problem for a block's view. @param {View} image @param {unknown} why @returns {ImageProblem[]} */
function problemOf(image, why) {
  if (typeof why !== 'string' || !hasOwn(WHY, why) || !isImage(image) || typeof image.id !== 'string'
    || !apply(trim, image.id, [])) return [];
  const name = withoutStop(nameOf(image));
  // What a browser draws for an <img> that fails: its alt text beside a broken-image icon, or nothing for alt="".
  const alt = typeof image.alt === 'string' && apply(trim, image.alt, []);
  const seen = alt ? 'a broken image with its description' : 'an empty space';
  /** @type {ImageProblem[]} */ const out = [];
  const message = `${name ? `Image “${name}”` : 'An image'} ${WHY[why](seen)}`;
  put(out, 0, { blockId: /** @type {string} */ (image.id), message, fix: 'src' });
  return out;
}

/**
 * An image block with an id as a problem on Web: a plain sentence naming it and why readers won't see it, and `src`,
 * its Image URL field. Without an id, or for a `why` that is not one of its own, none. Never throws.
 * @param {unknown} block @param {keyof typeof WHY} why @returns {ImageProblem[]}
 */
export function imageProblem(block, why) {
  try {
    return problemOf(viewOf(new SavedMap(), block), why);
  } catch { return []; }
}

/** A list's own length and its own enumerable data items below it, as [index, item] pairs in index order, or null
 * when it is no readable list. One pass: each key, `length` too, is described once.
 * @param {unknown} list @returns {{ length: number, items: [number, unknown][] } | null} */
function itemsOf(list) {
  try {
    if (!isArray(list)) return null;
    const keys = ownKeys(list);
    /** @type {[number, unknown][]} */ const all = [];
    let length = -1;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = describe(list, key);
      if (entry === undefined || !hasOwn(entry, 'value')) continue;
      if (key === 'length') length = entry.value;
      const n = +key;
      if (entry.enumerable === true && isSafeInteger(n) && n >= 0 && n < 0xffffffff && '' + n === key) {
        put(all, all.length, [n, entry.value]);
      }
    }
    if (!isSafeInteger(length) || length < 0 || length > 0xffffffff) return null;
    // A proxy may list its keys in any order: insert each item below `length` at its index's place.
    /** @type {[number, unknown][]} */ const items = [];
    for (let i = 0; i < all.length; i++) {
      if (all[i][0] >= length) continue;
      let j = items.length;
      for (; j > 0 && items[j - 1][0] > all[i][0]; j--) put(items, j, items[j - 1]);
      put(items, j, all[i]);
    }
    return { length, items };
  } catch { return null; }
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
      const view = viewOf(reads, items[i][1]);
      const source = isImage(view) ? sourceOf(view) : undefined;
      const found = source && !safePageUrl(source, true) ? problemOf(view, 'refused') : [];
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
  /** @type {ReturnType<typeof itemsOf>} */ let all;
  try {
    all = itemsOf(problems);
    if (all === null || all.items.length !== all.length) return [];
    for (let i = 0; i < all.length; i++) {
      if (all.items[i][0] !== i) return [];
      put(list, i, all.items[i][1]);
    }
  } catch { return []; }
  try {
    const pages = blocks === problems ? all : itemsOf(blocks);
    const reads = /** @type {Reads} */ (new SavedMap()), at = new SavedMap();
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
