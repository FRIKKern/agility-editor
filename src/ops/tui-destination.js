// Where an action, link or button pane points, as Terminal shows it. A stored block or pane is read as own data, and
// every built-in a reading uses is taken at module load, so a page that pollutes Object.prototype or String.prototype,
// adds a getter or proxy, or replaces Set, Map, RegExp or Object members changes no answer.
import { fieldPath } from '../model/binding.js';
import { safeActionUrl } from '../model/page-url.js';

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const isArray = Array.isArray, SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const exec = RegExp.prototype.exec;
// What the pane cannot show: a control, a bidi or other format character, or whitespace, which wrapping and padding
// cannot round-trip. Kept private, so no caller can move its lastIndex.
const UNSHOWN = /[\s\p{Cc}\p{Cf}]/u;
const REFUSED = Object.freeze({ __proto__: null });
const ABSENT = Object.freeze({ __proto__: null, value: undefined, shown: false });
/** What a bare fragment or a link to the section root reads as. */
export const PAGE_TOP = 'top of page';
/** Whether a pane can show the address as it is. @param {string} url */
export const canShow = (url) => apply(exec, UNSHOWN, [url]) === null;

/** @typedef {{ value: unknown, shown: boolean }} Entry */
/** @typedef {(object: unknown, key: string | number) => Entry} Reader */

/**
 * A reader of own data for one call that describes each (object, key) at most once, a number keyed as the string
 * that names it, so an object met twice (a pane that is its own block) is never asked again. A value that is no
 * object, or an absent key, has none and never reaches a prototype; an accessor or a trap's throw refuses the call.
 * `shown` is whether the data is enumerable, as bound-display.js's own-record reading of a binding needs.
 * @returns {Reader}
 */
function ownReader() {
  const objects = new SavedMap();
  return (object, key) => {
    if (object === null || (typeof object !== 'object' && typeof object !== 'function')) return ABSENT;
    const k = typeof key === 'number' ? '' + key : key;
    let fields = apply(mapGet, objects, [object]);
    if (fields === undefined) apply(mapSet, objects, [object, fields = new SavedMap()]);
    let entry = apply(mapGet, fields, [k]);
    if (entry === undefined) {
      let field = null;
      try {
        field = describe(object, k);
      } catch {}
      const ok = field === undefined || (field !== null && hasOwn(field, 'value'));
      entry = ok && field ? { __proto__: null, value: field.value, shown: field.enumerable === true }
        : ok ? ABSENT : REFUSED;
      apply(mapSet, fields, [k, entry]);
    }
    if (entry === REFUSED) throw REFUSED;
    return entry;
  };
}

/** A record, as own-data.js's ownRecord takes one: an object that is no list. @param {unknown} value */
function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    return !isArray(value);
  } catch {
    throw REFUSED;
  }
}

/** The safe field path a block is bound to, or '', as bound-display.js's boundField reads it: an own enumerable
 * binding record whose own enumerable field is a safe path. @param {Reader} read @param {unknown} block */
function bound(read, block) {
  const binding = isRecord(block) ? read(block, 'binding') : ABSENT;
  const field = binding.shown && isRecord(binding.value) ? read(binding.value, 'field') : ABSENT;
  return field.shown && typeof field.value === 'string' && fieldPath(field.value) ? field.value : '';
}

/** @param {unknown} type */
const isButton = (type) => type === 'action' || type === 'button';

/** @param {unknown} type @param {unknown} href @param {unknown} sectionId */
function destination(type, href, sectionId) {
  if (!isButton(type) && type !== 'link') return '';
  if (href === '#' || (typeof sectionId === 'string' && sectionId !== '' && href === '#' + sectionId)) return PAGE_TOP;
  return safeActionUrl(href);
}

/** An action pane's label row words, framed as a button: Web draws an action or button as one, and Terminal frames
 * its words as a form draws its submit, `[ Submit ]`. @param {unknown} type @param {string} words */
export const actionLabel = (type, words) => isButton(type) && words ? `[ ${words} ]` : words;

/** A bound action keeps its field display and omits the saved href. Its type, binding and href are each read once
 * as own data; an accessor or a trap's throw gives no destination.
 * @param {unknown} block @param {unknown} [sectionId] */
export function actionDestination(block, sectionId) {
  try {
    const read = ownReader(), type = read(block, 'type').value;
    if ((!isButton(type) && type !== 'link') || bound(read, block)) return '';
    return destination(type, read(block, 'href').value, sectionId);
  } catch {
    return '';
  }
}

/** The pane's destination, from the pane or its block, each key of each read once as own data; an accessor or a
 * trap's throw gives none. @param {unknown} node @param {unknown} [sectionId] */
export function paneDestination(node, sectionId) {
  try {
    const read = ownReader(), block = read(node, 'block').value;
    if (bound(read, node) || bound(read, block)) return '';
    const type = read(node, 'type').value ?? read(block, 'type').value;
    const url = destination(type, read(block, 'href').value ?? read(node, 'href').value, sectionId);
    // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
    return url !== PAGE_TOP && !canShow(url) ? '' : url;
  } catch {
    return '';
  }
}
