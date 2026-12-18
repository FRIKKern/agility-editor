// Reader words. Built-ins are taken at load, called via Reflect.apply; blocks are read as an own-data copy,
// which the helpers get too (some call live built-ins on it).
import { canvasLabel } from './block-name.js';
import { blockWords, cardWords, cleanWords, hasText, headingWords as authoredHeadingWords, paragraphWords }
  from './block-words.js';
import { boundField, displayBlock, readerGap, shortFieldTitle } from './bound-display.js';
import { listOf } from './list-items.js';
import { fieldGone, goneWords } from './missing-field.js';
import { shortLabel } from './short-label.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

const GLOBAL = globalThis;
const { apply, construct, ownKeys } = GLOBAL.Reflect, { isArray } = GLOBAL.Array, toNumber = GLOBAL.Number;
const { getOwnPropertyDescriptor: describe, defineProperty, hasOwn } = GLOBAL.Object, { isSafeInteger } = toNumber;
const toText = GLOBAL.String, URLType = GLOBAL.URL, { canParse } = URLType, MapType = GLOBAL.Map;
const { get: mapGet, set: mapSet, has: mapHas } = MapType.prototype, BUSY = {};
const hrefOf = /** @type {() => string} */ (apply(describe, undefined, [URLType.prototype, 'href'])?.get);
const { trim, toLowerCase: lower, toUpperCase: upper, slice, startsWith, charCodeAt: codeAt } = toText.prototype;

/** An own-data copy, records without prototype, a shared part copied once; undefined for a cycle, a throwing trap
 * or a list with a hole, an extra key or an odd, hidden or accessor index.
 * @param {unknown} value @param {Map<any, any>} memo @returns {any} */
function copy(value, memo = construct(MapType, [])) {
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value;
  if (apply(mapHas, memo, [value])) return (done => done === BUSY ? undefined : done)(apply(mapGet, memo, [value]));
  apply(mapSet, memo, [value, BUSY]);
  /** @type {any} */ let out;
  try {
    const keys = apply(ownKeys, undefined, [value]), list = apply(isArray, undefined, [value]);
    const length = list ? apply(describe, undefined, [value, 'length']).value : 0;
    out = !list ? { __proto__: null }
      : apply(isSafeInteger, undefined, [length]) && length >= 0 && length < 2 ** 32 && keys.length === length + 1
        ? [] : undefined;
    for (let i = 0; out && i < keys.length; i += 1) {
      const key = keys[i], slot = apply(describe, undefined, [value, key]);
      const data = slot?.enumerable === true && apply(hasOwn, undefined, [slot, 'value']);
      if (!list) {
        if (data && typeof key === 'string') put(out, key, copy(slot.value, memo));
      } else if (key !== 'length') {
        const at = apply(toNumber, undefined, [key]);
        if (data && apply(isSafeInteger, undefined, [at]) && at >= 0 && at < length
          && apply(toText, undefined, [at]) === key) put(out, at, copy(slot.value, memo));
        else out = undefined;
      }
    }
    if (list && out?.length !== length) out = undefined;
  } catch {
    out = undefined;
  }
  apply(mapSet, memo, [value, out]);
  return out;
}

/** @param {object} out @param {PropertyKey} key @param {unknown} value */
const put = (out, key, value) => apply(defineProperty, undefined,
  [out, key, { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);

/** A block's own-data copy, else an empty one. @param {unknown} block @returns {any} */
function own(block) {
  const out = copy(block);
  return out !== null && typeof out === 'object' ? out : { __proto__: null };
}

/** @param {unknown} value */
const str = (value) => typeof value === 'string' ? value : undefined;
/** @param {unknown} value */
const text = (value) => str(value) ?? '';

export const EMPTY_READER_COPY = 'This page has nothing to show yet.';

/** @param {Record<string, unknown>} section */
export const readerSectionTitle = (section) => (s => cleanWords(s.title) || cleanWords(s.heading))(own(section));

/** @param {Block} block */
export const isAction = (block) => (type => type === 'action' || type === 'button' || type === 'link')(own(block).type);

/** @param {Block} block */
export const isHeading = (block) => {
  const b = own(block);
  return !isAction(b) && (b.type === 'heading' || typeof b.heading === 'string');
};

/** @param {Block} block */
export const headingWords = (block) => (b => authoredHeadingWords(b) ?? canvasLabel(b, ''))(own(block));

/** @param {Block} block */
export const actionWords = (block) => (b => str(b.text) ?? canvasLabel(b, ''))(own(block));

/** Whether a text block shows readers nothing.
 * @param {Block} block */
export function emptyReaderBlock(block) {
  const b = own(block), type = b.type;
  if (isHeading(b)) return !hasText(headingWords(b));
  if (isAction(b)) return !hasText(actionWords(b));
  const list = listOf(b);
  if (list) return own(list).items?.length === 0;
  const prose = blockWords(b), p = own(prose);
  if (prose) return !hasText(p.title) && !hasText(p.text) && !hasText(p.attribution);
  if (type === 'cards' && copy(cardWords(b))?.length) return false;
  if (type === 'paragraph' || type === 'list' || type === 'cards' || type === 'custom') {
    return !hasText(paragraphWords(b) ?? str(b.text) ?? str(b.content) ?? canvasLabel(b, ''));
  }
  return false;
}

/** The block the live page and proof draw; undefined for a cell readers see as empty.
 * @param {Block} block @param {FieldTitles} [fields] */
export function liveReaderBlock(block, fields) {
  const b = own(block);
  if (!copy(block) || b.type === 'video' || own(readerGap(b, {}, fields)).message) return;
  const shown = displayBlock(b, {}, fields);
  if (!emptyReaderBlock(shown)) return shown;
}

/** A whole list's own-data copy, else none. @param {unknown} value @returns {any[]} */
const blocksOf = (value) => (list => apply(isArray, undefined, [list]) ? list : [])(copy(value));

/** The page's first words, cut short, for a tab title.
 * @param {(Block | undefined)[]} shown */
export const firstWords = (shown) => {
  const list = blocksOf(shown);
  for (let i = 0; i < list.length; i += 1) {
    const words = list[i] && cleanWords(canvasLabel(list[i], ''));
    if (words) return shortLabel(words);
  }
  return '';
};

const SCHEMES = ['https://', 'http://', 'mailto:', 'tel:'], NAMES = ['label', 'title', 'name'];

/** `value` less its first of `prefixes`, any ASCII case. @param {string} value @param {string[]} prefixes */
function unprefixed(value, prefixes) {
  next: for (let i = 0; i < prefixes.length; i += 1) {
    const prefix = prefixes[i];
    for (let at = 0; at < prefix.length; at += 1) {
      const code = apply(codeAt, value, [at]);
      if ((code >= 65 && code <= 90 ? code + 32 : code) !== apply(codeAt, prefix, [at])) continue next;
    }
    return apply(slice, value, [prefix.length]);
  }
  return value;
}

/** An address without its scheme, `www.` or closing slash. @param {unknown} url */
function bare(url) {
  const plain = unprefixed(unprefixed(apply(trim, text(url), []), SCHEMES), ['www.']);
  return apply(slice, plain, [-1]) === '/' ? apply(slice, plain, [0, -1]) : plain;
}

/** Whether a link's words are its own address. @param {string} words @param {string} href */
export const wordsAreAddress = (words, href) => !!text(href)
  && apply(lower, bare(words), []) === apply(lower, bare(href), []);

/** A link whose words are its address, read out: label, title or name with the bare address, else the bare address;
 * '' for other links. @param {Block} block @param {string} words @param {string} href */
export function addressLinkName(block, words, href) {
  if (!wordsAreAddress(words, href)) return '';
  let named = '';
  for (let i = 0; i < NAMES.length && !named; i += 1) {
    const name = cleanWords(own(block)[NAMES[i]]);
    if (name && !wordsAreAddress(name, href)) named = name;
  }
  const short = bare(href);
  return named ? `${named}, ${short}` : short === apply(trim, text(words), []) ? '' : short;
}

/** Where a link goes, as paper prints it: '' for a place on this page or words that are the address; a path starts
 * from the page's address when known. @param {string} words @param {string} href @param {unknown} pageUrl */
export function printedAddress(words, href, pageUrl) {
  href = text(href);
  if (!href || apply(startsWith, href, ['#']) || wordsAreAddress(words, href)) return '';
  if (apply(startsWith, href, ['/']) && typeof pageUrl === 'string' && apply(canParse, URLType, [href, pageUrl])) {
    return apply(hrefOf, construct(URLType, [href, pageUrl]), []);
  }
  return unprefixed(href, ['mailto:', 'tel:']);
}

/** Proof's warning when readers miss a heading filled from `name`, `what` saying the cost. @param {string} name
 * @param {FieldTitles | undefined} fields @param {string} what */
function missedHeading(name, fields, what) {
  const fix = `${what}. Give it a fallback.`, head = `${apply(upper, fix[0], [])}${apply(slice, fix, [1])}`;
  return fieldGone(name, fields) ? `${goneWords(name, 'A heading')} ${head}`
    : `${shortFieldTitle(name, fields)} has no value yet, so ${fix}`;
}

/** Proof's warning when a missed heading leaves a gap, `jump` the gap ("jump from level 1 to level 3").
 * @param {string} name @param {FieldTitles | undefined} fields @param {string} jump */
export const headingGapWarning = (name, fields, jump) => missedHeading(name, fields, `readers’ headings ${jump}`);

/** Proof's warning when readers get other blocks but none of the page's headings, naming the first heading's field
 * or its blank words. @param {Block[]} blocks
 * @param {FieldTitles | undefined} fields @returns {string[]} */
export function noHeadingWarnings(blocks, fields) {
  const list = blocksOf(blocks);
  let first, shown = false;
  for (let i = 0; i < list.length; i += 1) {
    if (first === undefined && isHeading(list[i])) first = list[i];
    if (liveReaderBlock(list[i], fields)) {
      if (isHeading(list[i])) return [];
      shown = true;
    }
  }
  if (first === undefined || !shown) return [];
  const bound = boundField(first), none = 'the live page has no heading';
  return [bound ? missedHeading(bound, fields, none) : `The heading has no words yet, so ${none}. Give it words.`];
}
