// The SVG images in an email's HTML, by block. The HTML is read as a string only, with private copies of its patterns
// and every built-in taken at load, so a page that later replaces a RegExp, String, Number, Set, Map, Array, Object or
// Reflect member, or plants a prototype key or setter, changes no answer, and none of what it planted runs.
// References in a block id or an image address decode as mail-entities.js's decode does: its answer for each named
// reference and each Windows-1252 number is taken once at load, so no call runs that helper or its tables.
import { ATTRIBUTE_REFERENCE, decode } from './mail-entities.js';

// Taken once, so a page that replaces one later cannot change what Client support lists.
const apply = Reflect.apply, define = Object.defineProperty, freeze = Object.freeze, create = Object.create;
const exec = RegExp.prototype.exec, slice = String.prototype.slice, charCode = String.prototype.charCodeAt;
const parseNumber = Number.parseInt, fromCodePoint = String.fromCodePoint;
const SavedSet = Set, setHas = Set.prototype.has, setAdd = Set.prototype.add;

// A row opens with its block id (mail-markup.js), so each image belongs to the last id before it.
const PARTS = /data-block-id=\x22([^\x22]*)\x22|<img src=\x22([^\x22]*)\x22/g;
// An address names an SVG file when its path, before any `?` or `#`, ends in `.svg`; or it is an SVG data URL.
const SVG_PATH = /^[^?#]*\.svg(?:[?#]|$)/i, SVG_DATA = /^data:image\/svg/i;
const REFERENCES = new RegExp(ATTRIBUTE_REFERENCE, 'g');

/** Each named reference's text and each code point from 0x80 to 0x9f's, as decode gives them at load. */
const NAMED = apply(create, undefined, [null]), LEGACY = apply(create, undefined, [null]);
for (const [, name] of ATTRIBUTE_REFERENCE.matchAll(/\|([A-Za-z\d]+)(?=[|)])/g)) NAMED[name] = decode(`&${name};`);
for (let point = 0x80; point <= 0x9f; point++) LEGACY[point] = decode(`&#${point};`);
apply(freeze, undefined, [NAMED]);
apply(freeze, undefined, [LEGACY]);

/** Whether `re` matches `text`, by the taken exec. @param {RegExp} re @param {string} text */
const matches = (re, text) => apply(exec, re, [text]) !== null;

/** Puts `value` last in `list` as data: no Array.prototype setter runs. @param {string[]} list @param {string} value */
function put(list, value) {
  apply(define, undefined, [list, list.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    writable: true, enumerable: true, configurable: true })]);
}

/** The text of one reference REFERENCES matched. @param {string} reference */
function referenceText(reference) {
  if (apply(charCode, reference, [1]) !== 0x23) return NAMED[apply(slice, reference, [1, -1])];
  const mark = apply(charCode, reference, [2]), hex = mark === 0x78 || mark === 0x58;
  const point = apply(parseNumber, undefined, [apply(slice, reference, [hex ? 3 : 2, -1]), hex ? 16 : 10]);
  if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return '�';
  return point >= 0x80 && point <= 0x9f ? LEGACY[point] : apply(fromCodePoint, undefined, [point]);
}

/** `value` with its references decoded, as decode does. @param {string} value */
function decoded(value) {
  let text = '', from = 0, match;
  REFERENCES.lastIndex = 0;
  while ((match = apply(exec, REFERENCES, [value])) !== null) {
    const reference = match[0], at = match.index;
    text += apply(slice, value, [from, at]) + referenceText(reference);
    from = at + reference.length;
  }
  return text + apply(slice, value, [from]);
}

/** The ids of the blocks whose image in the email's HTML is an SVG, in order, each once. Gmail and Outlook do not
 * draw SVG, so Client support lists them (mail-matrix.js). @param {unknown} html @returns {string[]} */
export function svgImages(html) {
  /** @type {string[]} */ const ids = [];
  if (typeof html !== 'string') return ids;
  const seen = new SavedSet();
  let blockId = '', match;
  PARTS.lastIndex = 0;
  while ((match = apply(exec, PARTS, [html])) !== null) {
    const id = match[1], src = match[2];
    if (id !== undefined) blockId = decoded(id);
    else if (blockId && !apply(setHas, seen, [blockId])) {
      const address = decoded(src);
      if (matches(SVG_PATH, address) || matches(SVG_DATA, address)) {
        apply(setAdd, seen, [blockId]);
        put(ids, blockId);
      }
    }
  }
  return ids;
}
