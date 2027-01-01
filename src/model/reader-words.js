// Read blocks as own data before passing them to display helpers.
import { canvasLabel } from './block-name.js';
import { blockWords, cardWords, cleanWords, hasText, headingWords as authoredHeadingWords, paragraphWords }
  from './block-words.js';
import { boundField, boundHero, displayBlock, readerGap, shortFieldTitle } from './bound-display.js';
import { listOf } from './list-items.js';
import { fieldGone, goneWords } from './missing-field.js';
import { saidAddress, webBase, wordsAreAddress } from './page-url.js';
import { shortLabel } from './short-label.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ memo: Map<any, any>, left: number, lossy?: boolean }} Reads */

const GLOBAL = globalThis;
const { apply, construct, ownKeys } = GLOBAL.Reflect, { isArray } = GLOBAL.Array, toNumber = GLOBAL.Number;
const { getOwnPropertyDescriptor: describe, defineProperty, hasOwn } = GLOBAL.Object, { isSafeInteger } = toNumber;
const toText = GLOBAL.String, MapType = GLOBAL.Map, { get: mapGet, set: mapSet, has: mapHas } = MapType.prototype;
// A vm sandbox may lack URL; a site path then prints as written. A try, which a bundler cannot fold away.
const URLType = GLOBAL.URL;
/** @type {any} */ let canParse, hrefOf;
try {
  canParse = URLType.canParse, hrefOf = apply(describe, undefined, [URLType.prototype, 'href']).get;
} catch {}
const { trim, toLowerCase: lower, toUpperCase: upper, slice, startsWith, charCodeAt: codeAt } = toText.prototype;
const MAX_DEPTH = 64, MAX_STEPS = 2 ** 20;

/** @returns {Reads} */
const scope = () => /** @type {any} */ ({ __proto__: null, memo: construct(MapType, []), left: MAX_STEPS });

/** Spends `n` steps; a spent budget stays spent. @param {Reads} reads @param {number} n */
const spend = (reads, n) => (reads.left = reads.left > n ? reads.left - n : 0) > 0;

/** @param {any} out @param {PropertyKey} key @param {unknown} value */
const put = (out, key, value) => apply(defineProperty, undefined,
  [out, key, { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);

/** An own-data copy: null-prototype records, shared parts copied once, cycles kept. Undefined and `lossy` for a
 * throwing trap, a list with a hole, extra key or bad index, or past depth or budget; a record drops a hidden or
 * accessor field, marking `lossy`.
 * @param {unknown} value @param {Reads} reads @param {number} [depth] @returns {any} */
function copy(value, reads, depth = 0) {
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value;
  if (!spend(reads, 1)) return lose(reads);
  if (apply(mapHas, reads.memo, [value])) return apply(mapGet, reads.memo, [value]) ?? lose(reads);
  if (depth >= MAX_DEPTH) return lose(reads);
  /** @type {any} */ let out, n = 0, keyAt = { __proto__: null }, valueAt = { __proto__: null };
  try {
    const keys = apply(ownKeys, undefined, [value]), list = apply(isArray, undefined, [value]);
    if (!spend(reads, keys.length)) return lose(reads);
    const length = list ? apply(describe, undefined, [value, 'length'])?.value : 0;
    out = !list ? { __proto__: null }
      : apply(isSafeInteger, undefined, [length]) && length >= 0 && length < 2 ** 32 && keys.length === length + 1
        ? [] : undefined;
    for (let i = 0; out && i < keys.length; i += 1) {
      const key = keys[i], slot = apply(describe, undefined, [value, key]);
      const data = slot?.enumerable === true && apply(hasOwn, undefined, [slot, 'value']);
      if (!list) {
        if (typeof key !== 'string') continue;
        if (!data) reads.lossy = true;
        else keyAt[n] = key, valueAt[n++] = slot.value;
      } else if (key !== 'length') {
        const at = apply(toNumber, undefined, [key]);
        if (data && apply(isSafeInteger, undefined, [at]) && at >= 0 && at < length
          && apply(toText, undefined, [at]) === key) keyAt[n] = at, valueAt[n++] = slot.value;
        else out = undefined;
      }
    }
    if (list && n !== length) out = undefined;
  } catch {
    out = undefined;
  }
  // Memoized before its parts, so a cycle gets this copy.
  apply(mapSet, reads.memo, [value, out]);
  if (out === undefined) return lose(reads);
  for (let i = 0; i < n; i += 1) put(out, keyAt[i], copy(valueAt[i], reads, depth + 1));
  return reads.left > 0 ? out : lose(reads);
}

/** @param {Reads} reads @returns {undefined} */
const lose = (reads) => void (reads.lossy = true);

const record = (/** @type {any} */ out) => out !== null && typeof out === 'object' ? out : { __proto__: null };
/** A copy, else an empty record. @param {unknown} block @param {Reads} reads */
const own = (block, reads) => record(copy(block, reads));

/** @param {unknown} v */
const str = (v) => typeof v === 'string' ? v : undefined, text = (/** @type {unknown} */ v) => str(v) ?? '';

export const EMPTY_READER_COPY = 'This page has nothing to show yet.';

/** @param {Record<string, unknown>} section */
export const readerSectionTitle = (section) =>
  (s => cleanWords(s.title) || cleanWords(s.heading))(own(section, scope()));

// Read a record already copied.
/** @param {any} b */ const isActionCopy = (b) => (t => t === 'action' || t === 'button' || t === 'link')(b.type);
/** @param {any} b */
const isHeadingCopy = (b) => !isActionCopy(b) && (b.type === 'heading' || typeof b.heading === 'string');
/** @param {any} b */ const headingWordsOf = (b) => authoredHeadingWords(b) ?? canvasLabel(b, '');
/** @param {any} b */ const actionWordsOf = (b) => str(b.text) ?? canvasLabel(b, '');
/** `f` on a fresh copy. @template T @param {(b: any) => T} f */
const fresh = (f) => (/** @type {Block} */ block) => f(own(block, scope()));
export const isAction = fresh(isActionCopy), isHeading = fresh(isHeadingCopy);
export const headingWords = fresh(headingWordsOf), actionWords = fresh(actionWordsOf);

/** A block read in part is left for its surface to refuse.
 * @param {unknown} block @param {Reads} reads @returns {boolean} */
function emptyIn(block, reads) {
  reads.lossy = false;
  const b = own(block, reads), type = b.type;
  if (reads.lossy) return false;
  if (isHeadingCopy(b)) return !hasText(headingWordsOf(b));
  if (isActionCopy(b)) return !hasText(actionWordsOf(b));
  const list = listOf(b);
  if (list) return own(list, reads).items?.length === 0;
  const prose = blockWords(b), p = own(prose, reads);
  if (reads.lossy || !reads.left) return false;
  if (prose) return !hasText(p.title) && !hasText(p.text) && !hasText(p.attribution);
  if (type === 'cards' && copy(cardWords(b), reads)?.length) return false;
  if (type === 'paragraph' || type === 'list' || type === 'cards' || type === 'custom') {
    return !hasText(paragraphWords(b) ?? str(b.text) ?? str(b.content) ?? canvasLabel(b, ''));
  }
  return false;
}

/** @param {Block} block */
export const emptyReaderBlock = (block) => emptyIn(block, scope());

/** @param {unknown} block @param {FieldTitles | undefined} fields @param {Reads} reads */
function liveIn(block, fields, reads, doc = {}, intro = doc) {
  const read = copy(block, reads), b = record(read);
  const hero = boundHero(b, intro);
  if (hero) return hero;
  if (!read || b.type === 'video' || own(readerGap(b, doc, fields), reads).message) return;
  const shown = displayBlock(b, doc, fields);
  if (!emptyIn(shown, reads)) return shown;
}

/** What the live page and proof draw; undefined for a cell readers see as empty.
 * @param {Block} block @param {FieldTitles} [fields] */
export const liveReaderBlock = (block, fields, doc = {}, intro = doc) => liveIn(block, fields, scope(), doc, intro);

/** A whole list's copy, else none. @param {unknown} value @param {Reads} reads @returns {any[]} */
const blocksOf = (value, reads) => (list => apply(isArray, undefined, [list]) ? list : [])(copy(value, reads));

/** The page's first words, cut short, for a tab title. @param {(Block | undefined)[]} shown */
export const firstWords = (shown) => {
  const reads = scope(), list = blocksOf(shown, reads);
  for (let i = 0; i < list.length && spend(reads, 1); i += 1) {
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

export { wordsAreAddress };
/** The same but for `www.`? @param {string} words @param {string} href */
const sameSaid = (words, href) => !!text(href)
  && apply(lower, bare(words), []) === apply(lower, bare(href), []);

/** A link whose words are its address, read out: label, title or name and the bare address, else that address;
 * '' for other links. @param {Block} block @param {string} words @param {string} href */
export function addressLinkName(block, words, href) {
  if (!sameSaid(words, href)) return '';
  const b = own(block, scope());
  let named = '';
  for (let i = 0; i < NAMES.length && !named; i += 1) {
    const name = cleanWords(b[NAMES[i]]);
    if (name && !sameSaid(name, href)) named = name;
  }
  const short = saidAddress(href);
  return named ? `${named}, ${short}` : short === apply(trim, text(words), []) ? '' : short;
}

/** Skip fragments and compare words only with the saved href. A path can resolve to a significant final slash.
 * @param {string} words @param {string} href @param {unknown} pageUrl */
export function printedAddress(words, href, pageUrl) {
  href = text(href);
  if (!href || apply(startsWith, href, ['#'])
    || sameSaid(words, href) && wordsAreAddress(words, href)) return '';
  const at = [href, webBase(pageUrl)];
  if (apply(startsWith, href, ['/']) && hrefOf && canParse && apply(canParse, URLType, at))
    return apply(hrefOf, construct(URLType, at), []);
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
 * or its blank words. @param {Block[]} blocks @param {FieldTitles | undefined} fields @returns {string[]} */
export function noHeadingWarnings(blocks, fields) {
  const reads = scope(), list = blocksOf(blocks, reads);
  let first, shown = false;
  for (let i = 0; i < list.length && spend(reads, 1); i += 1) {
    if (first === undefined && isHeadingCopy(record(list[i]))) first = list[i];
    if (liveIn(list[i], fields, reads)) {
      if (isHeadingCopy(record(list[i]))) return [];
      shown = true;
    }
  }
  if (first === undefined || !shown) return [];
  const bound = boundField(first), none = 'the live page has no heading';
  return [bound ? missedHeading(bound, fields, none) : `The heading has no words yet, so ${none}. Give it words.`];
}
