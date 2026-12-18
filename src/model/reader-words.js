// Reader words. Blocks and lists are read as own enumerable data, every built-in taken at load and called
// through Reflect.apply: no getter runs, no prototype supplies a value, a replaced built-in changes no answer, and a
// throwing trap or revoked proxy reads as nothing. Imported helpers keep their own reads.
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
const toText = GLOBAL.String, URLType = GLOBAL.URL, { canParse } = URLType;
const hrefOf = /** @type {() => string} */ (describe(URLType.prototype, 'href')?.get);
const { trim, toLowerCase: lower, toUpperCase: upper, slice, startsWith, charCodeAt: codeAt } = toText.prototype;

/** `value`'s own enumerable data at `key`, else undefined. @param {unknown} value @param {string} key @returns {any} */
function field(value, key) {
  try {
    const slot = apply(describe, undefined, [value, key]);
    return slot?.enumerable === true && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : undefined;
  } catch {
    return undefined;
  }
}

/** A copy of a whole list; null for a hole, a hidden, accessor or odd index ('01', '-0', '0.5'), an extra key or a
 * throwing trap. @param {unknown} value @returns {unknown[] | null} */
function entries(value) {
  try {
    if (!apply(isArray, undefined, [value])) return null;
    const size = apply(describe, undefined, [value, 'length']);
    const length = size && apply(hasOwn, undefined, [size, 'value']) ? size.value : -1;
    if (!apply(isSafeInteger, undefined, [length]) || length < 0 || length > 4294967295) return null;
    const keys = apply(ownKeys, undefined, [value]), out = [];
    if (keys.length !== length + 1) return null;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (key === 'length') continue;
      const at = apply(toNumber, undefined, [key]);
      if (!apply(isSafeInteger, undefined, [at]) || at >= length || apply(toText, undefined, [at]) !== key) return null;
      const slot = apply(describe, undefined, [value, key]);
      if (slot?.enumerable !== true || !apply(hasOwn, undefined, [slot, 'value'])) return null;
      apply(defineProperty, undefined, [out, at, { __proto__: null, value: slot.value, writable: true,
        enumerable: true, configurable: true }]);
    }
    return out.length === length ? out : null;
  } catch {
    return null;
  }
}

/** @param {unknown} value */
const str = (value) => typeof value === 'string' ? value : undefined;
/** @param {unknown} value */
const text = (value) => str(value) ?? '';

export const EMPTY_READER_COPY = 'This page has nothing to show yet.';

/** @param {Record<string, unknown>} section */
export const readerSectionTitle = (section) =>
  cleanWords(field(section, 'title')) || cleanWords(field(section, 'heading'));

/** @param {Block} block */
export const isAction = (block) => {
  const type = field(block, 'type');
  return type === 'action' || type === 'button' || type === 'link';
};

/** @param {Block} block */
export const isHeading = (block) => !isAction(block)
  && (field(block, 'type') === 'heading' || typeof field(block, 'heading') === 'string');

/** @param {Block} block */
export const headingWords = (block) => authoredHeadingWords(block) ?? canvasLabel(block, '');

/** @param {Block} block */
export const actionWords = (block) => str(field(block, 'text')) ?? canvasLabel(block, '');

/** Whether a text block has nothing to draw for a reader. A canvas label can still name its layer.
 * @param {Block} block */
export function emptyReaderBlock(block) {
  if (isHeading(block)) return !hasText(headingWords(block));
  if (isAction(block)) return !hasText(actionWords(block));
  const list = listOf(block);
  if (list) return entries(field(list, 'items'))?.length === 0;
  const prose = blockWords(block);
  if (prose) {
    return !hasText(field(prose, 'title')) && !hasText(field(prose, 'text')) && !hasText(field(prose, 'attribution'));
  }
  const type = field(block, 'type');
  if (type === 'cards' && entries(cardWords(block))?.length) return false;
  if (type === 'paragraph' || type === 'list' || type === 'cards' || type === 'custom') {
    const words = paragraphWords(block) ?? str(field(block, 'text')) ?? str(field(block, 'content'));
    return !hasText(words ?? canvasLabel(block, ''));
  }
  return false;
}

/** The block the live page and its proof draw, or undefined for a cell readers will see as empty.
 * @param {Block} block @param {FieldTitles} [fields] */
export function liveReaderBlock(block, fields) {
  if (field(block, 'type') === 'video' || field(readerGap(block, {}, fields), 'message')) return;
  const shown = displayBlock(block, {}, fields);
  if (!emptyReaderBlock(shown)) return shown;
}

/** The page's first words, cut short, for a tab title when it has no heading and no title.
 * @param {(Block | undefined)[]} shown */
export const firstWords = (shown) => {
  const list = entries(shown) ?? [];
  for (let i = 0; i < list.length; i += 1) {
    const words = list[i] && cleanWords(canvasLabel(/** @type {Block} */ (list[i]), ''));
    if (words) return shortLabel(words);
  }
  return '';
};

const SCHEMES = ['https://', 'http://', 'mailto:', 'tel:'], NAMES = ['label', 'title', 'name'];

/** `value` without the first of `prefixes` it starts with, ASCII letters in any case. @param {string} value
 * @param {string[]} prefixes */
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
  return plain[plain.length - 1] === '/' ? apply(slice, plain, [0, -1]) : plain;
}

/** Whether a link's words are its own address. @param {string} words @param {string} href */
export const wordsAreAddress = (words, href) => !!text(href)
  && apply(lower, bare(words), []) === apply(lower, bare(href), []);

/** How a link whose words are its own address is read out: its label, title or name with its address bare, else
 * the bare address. '' for any other link, which its words name. @param {Block} block @param {string} words
 * @param {string} href */
export function addressLinkName(block, words, href) {
  if (!wordsAreAddress(words, href)) return '';
  let own = '';
  for (let i = 0; i < NAMES.length && !own; i += 1) {
    const name = cleanWords(field(block, NAMES[i]));
    if (name && !wordsAreAddress(name, href)) own = name;
  }
  const short = bare(href);
  return own ? `${own}, ${short}` : short === apply(trim, text(words), []) ? '' : short;
}

/** Where a link goes, as paper prints it after its words: '' for a place on this page or a link whose words are its
 * address. A path on this site starts from the page's address when that is known.
 * @param {string} words @param {string} href @param {unknown} pageUrl */
export function printedAddress(words, href, pageUrl) {
  href = text(href);
  if (!href || apply(startsWith, href, ['#']) || wordsAreAddress(words, href)) return '';
  if (apply(startsWith, href, ['/']) && typeof pageUrl === 'string' && apply(canParse, URLType, [href, pageUrl])) {
    return apply(hrefOf, construct(URLType, [href, pageUrl]), []);
  }
  return unprefixed(href, ['mailto:', 'tel:']);
}

/** Proof's warning when readers miss a heading filled from field `name`, `what` saying what that costs them. A field
 * the list lacks is named in quotes, as Block content names it.
 * @param {string} name @param {FieldTitles | undefined} fields @param {string} what */
function missedHeading(name, fields, what) {
  const fix = `${what}. Give it a fallback.`, head = `${apply(upper, fix[0], [])}${apply(slice, fix, [1])}`;
  return fieldGone(name, fields) ? `${goneWords(name, 'A heading')} ${head}`
    : `${shortFieldTitle(name, fields)} has no value yet, so ${fix}`;
}

/** Proof's warning when a heading readers miss leaves a gap in their levels, `jump` the gap ("jump from level 1 to
 * level 3"). @param {string} name @param {FieldTitles | undefined} fields
 * @param {string} jump */
export const headingGapWarning = (name, fields, jump) => missedHeading(name, fields, `readers’ headings ${jump}`);

/** Proof's warning when the page has headings and readers get none of them, though they get other blocks: no later
 * heading skips a level, so the gap warning never says it. It names the first heading's field, or its blank words.
 * With every block left out, the empty page's note says it all. @param {Block[]} blocks
 * @param {FieldTitles | undefined} fields @returns {string[]} */
export function noHeadingWarnings(blocks, fields) {
  const list = /** @type {Block[]} */ (entries(blocks) ?? []);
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
