// How Email draws a picture: a web or attached image with its alt, a description without usable bytes, or its
// caption alone when it has no alt. Each choice a reader would miss is noted on the row (mail-links.js).
// The picture, the row and the caption are read as own data, each object described once per call, with every
// built-in taken at module load: no getter, setter or prototype member runs or supplies a value, and a hostile or
// revoked proxy is no data. The caption goes to the text helpers as one snapshot, so they describe nothing again.
import { safePageUrl } from '../model/page-url.js';
import { CREDIT, PHOTO } from './mail-article.js';
import { attachPicture } from './mail-attachments.js';
import { pageAddress, urlAttribute } from './mail-links.js';
import { DESCRIPTION_STYLE, escape, IMAGE_STYLE, relativeMailUrl, visible } from './mail-markup.js';
import { optionalParagraph, paragraph, plain } from './mail-text.js';

/** @typedef {import('../model/binding.js').DocValues} Data */
/** @import {Row} from './mail-links.js' */
/** @typedef {{ list: boolean, length: number, data: Record<string, unknown>, items: [number, unknown][] }} Own */
/** @typedef {(value: unknown) => Own} Reader */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const mapDelete = Map.prototype.delete, regExpTest = RegExp.prototype.test;
const trim = String.prototype.trim, toWellFormed = String.prototype.toWellFormed;
const DATA_URL = /^data:/i;
// Deeper caption content is left out, so a caption nested past any real one cannot exhaust the stack.
const MAX_DEPTH = 64;
// A caption list's places past this are left out, so a list's own length cannot make the copy huge.
const MAX_LENGTH = 65536;
// A function in a caption is no text: the text helpers refuse this stand-in without touching the stored one.
const NOT_TEXT = Object.freeze(() => {});
/** @type {Own} */
const NO_DATA = Object.freeze({ __proto__: null, list: false, length: 0, data: Object.freeze({ __proto__: null }),
  items: /** @type {[number, unknown][]} */ (/** @type {unknown} */ (Object.freeze([]))) });

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return isSafeInteger(index) && index >= 0 && index < 0xffffffff && '' + index === key ? index : -1;
}

/** One pass over the value's own string keys, each described once (a list's `length` too); accessors and hidden keys
 * supply nothing. A list keeps its own indexes below its own length, in order. A trap's throw is no data.
 * @param {object} value @returns {Own} */
function describeAll(value) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {[number, unknown][]} */ const found = [];
  let list = false, length = -1;
  try {
    list = isArray(value);
    const keys = ownKeys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i], index = list && typeof key === 'string' ? indexOf(key) : -1;
      if (typeof key !== 'string' || (list && key !== 'length' && index < 0)) continue;
      const field = describe(value, key);
      if (field === undefined || !hasOwn(field, 'value')) continue;
      if (list && key === 'length') length = field.value;
      else if (field.enumerable !== true) continue;
      else if (!list) put(data, key, field.value);
      else {
        let at = found.length;
        for (; at > 0 && found[at - 1][0] > index; at -= 1) put(found, at, found[at - 1]);
        put(found, at, [index, field.value]);
      }
    }
  } catch {
    return NO_DATA;
  }
  if (!list) return { list, length: 0, data, items: found };
  if (!isSafeInteger(length) || length < 0 || length > 0xffffffff) length = 0;
  /** @type {[number, unknown][]} */ const items = [];
  for (let i = 0; i < found.length && found[i][0] < length; i += 1) put(items, i, found[i]);
  return { list, length, data: NO_DATA.data, items };
}

/** A reader for one call: each object is described once, however often it is met. @returns {Reader} */
function reader() {
  const seen = new SavedMap();
  return (value) => {
    if (value === null || typeof value !== 'object') return NO_DATA;
    let found = apply(mapGet, seen, [value]);
    if (found === undefined) apply(mapSet, seen, [value, found = describeAll(value)]);
    return found;
  };
}

/** A record's own data, or the empty record for a list, no object or no data. @param {Reader} read
 * @param {unknown} value */
const recordOf = (read, value) => read(value).data;

/** A copy of the value's own data for the text helpers, from one description of each object: records have no
 * prototype and lists have no holes, so no prototype member fills a gap. Each copy is made for one depth and points
 * only one level deeper, so no chain of copies, shared or not, runs past MAX_DEPTH; an object met again inside itself
 * or deeper is left out, as are a list's places past MAX_LENGTH. @param {Reader} read @param {unknown} value */
function snapshot(read, value) {
  const copies = new SavedMap(), path = new SavedMap();
  /** @param {unknown} from @param {number} depth @returns {unknown} */
  const take = (from, depth) => {
    if (typeof from === 'function') return NOT_TEXT;
    if (from === null || typeof from !== 'object') return from;
    if (depth > MAX_DEPTH || apply(mapHas, path, [from])) return undefined;
    /** @type {Record<string, unknown>} */ let made = apply(mapGet, copies, [from]);
    if (made === undefined) apply(mapSet, copies, [from, made = { __proto__: null }]);
    if (hasOwn(made, depth)) return made[depth];
    const found = read(from), to = found.list ? [] : { __proto__: null };
    put(made, depth, to);
    apply(mapSet, path, [from, true]);
    // A hole is written as undefined: the text helpers read it as no words, as they read a hole, without a prototype.
    for (let i = 0, at = 0, end = found.length < MAX_LENGTH ? found.length : MAX_LENGTH; i < end; i += 1) {
      const here = at < found.items.length && found.items[at][0] === i;
      put(to, i, here ? take(found.items[at++][1], depth + 1) : undefined);
    }
    const keys = found.list ? [] : ownKeys(found.data);
    for (let i = 0; i < keys.length; i += 1) {
      const key = /** @type {string} */ (keys[i]), kept = take(found.data[key], depth + 1);
      if (kept !== undefined) put(to, key, kept);
    }
    apply(mapDelete, path, [from]);
    return to;
  };
  return take(value, 0);
}

/** @param {Data} media @param {Row} row @param {import('./mail-attachments.js').Attachment[]} [pictures] */
export function mailImage(media, row, pictures) {
  const read = reader(), picture = recordOf(read, media), line = recordOf(read, row);
  const { src, alt, decorative } = picture, { note: noteOf, pageUrl } = line;
  const caption = snapshot(read, picture.caption);
  /** @param {Parameters<Row['note']>[0]} reason */
  const note = (reason) => {
    try {
      if (typeof noteOf === 'function') apply(noteOf, row, [reason]);
    } catch {
      // A revoked function proxy or a note that throws loses its note; the picture is still drawn.
    }
  };
  // Keep the ledger row and any bound field markers with no visible image.
  if (src == null || (typeof src === 'string' && !apply(trim, src, []))) {
    note('image-omitted');
    return (visible(alt) ? paragraph(alt) : '') + optionalParagraph(caption) || '<p></p>';
  }
  const bare = decorative === true || decorative === 'yes';
  // Where mail apps block images, one without alt shows as its file name or nothing at all, and a caption is not
  // a description: leave it out and say so (Stage 1, ADR 0008). A decorative image has empty alt by design.
  if (!bare && !visible(alt)) {
    note({ kind: 'image-no-alt', label: plain(caption) });
    return optionalParagraph(caption) || '<p></p>';
  }
  // The HTML never carries a data URL. Fall back to the description if there is no usable inline part.
  const words = bare || !visible(alt) ? '' : alt, inline = apply(regExpTest, DATA_URL, [safePageUrl(src, true)]);
  const attached = inline && pictures && attachPicture(pictures, src);
  if (inline && !attached && words) note('image-description');
  // A site path goes out at an https page address; another address lists it.
  const local = !inline && relativeMailUrl(src), full = local && pageAddress(local, pageUrl);
  if (local && !full && pageUrl) note({ kind: 'relative-image', href: apply(toWellFormed, local, []), label: words });
  const style = pictures ? PHOTO : IMAGE_STYLE;
  // Only this writer assigns Content-IDs. A supplied cid: is never an authored URL.
  const authored = typeof src === 'string' && apply(regExpTest, /^cid:/i, [src]) ? '' : src;
  const shown = inline && !attached ? words && paragraph(`Image: ${words}`, DESCRIPTION_STYLE)
    : `<img src="${urlAttribute(attached || full || authored)}" alt="${escape(words)}"${style}>`;
  // An empty caption under a picture is no line: it only pushed the picture from its own heading.
  const said = !shown || visible(plain(caption ?? ''));
  const credit = said && caption != null ? paragraph(caption, pictures && shown ? CREDIT : '') : '';
  return shown + credit || '<p></p>';
}
