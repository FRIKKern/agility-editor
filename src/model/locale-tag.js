// A locale tag read into its parts, beside page code that may replace a String, RegExp, Map, Set or Array member, so
// it leans on none: every member is taken once, here, and called through the saved Reflect.apply. Loops are indexed
// and no array is spread, destructured or iterated, so a replaced Symbol.iterator decides nothing.

export const apply = Reflect.apply;
const exec = RegExp.prototype.exec, charCodeAt = String.prototype.charCodeAt, slice = String.prototype.slice;
const trim = String.prototype.trim, lower = String.prototype.toLowerCase, upper = String.prototype.toUpperCase;
const defineProperty = Reflect.defineProperty, mapGet = Map.prototype.get, setHas = Set.prototype.has;

/** The match of `pattern` in `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const run = (pattern, text) => apply(exec, pattern, [text]);
/** Whether `pattern` matches `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => run(pattern, text) !== null;
/** The map's value for `key`, by the saved get. @template V @param {Map<string, V>} map @param {unknown} key
 * @returns {V | undefined} */
export const lookup = (map, key) => apply(mapGet, map, [key]);
/** Whether the set holds `key`, by the saved has. @param {Set<unknown>} set @param {unknown} key */
export const holds = (set, key) => apply(setHas, set, [key]);
/** The text without spaces or line ends at either end, by the saved trim. @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text @param {number} at */
export const codeAt = (text, at) => apply(charCodeAt, text, [at]);

/** Appends `value` as plain data: the descriptor has no prototype, and an Array.prototype setter never runs.
 * @template T @param {T[]} list @param {T} value */
export function push(list, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [list, list.length, /** @type {PropertyDescriptor} */ (entry)]);
}

/** The text cut at each `-` (code 45). @param {string} text */
function dashed(text) {
  /** @type {string[]} */ const parts = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && codeAt(text, i) !== 45) continue;
    push(parts, cut(text, start, i));
    start = i + 1;
  }
  return parts;
}

/** Whether a list has a value twice. @param {string[]} list */
function repeats(list) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[i] === list[j]) return true;
  return false;
}

/** The text with each `_` (code 95) as `-`. @param {string} text */
function dashes(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) out += codeAt(text, i) === 95 ? '-' : cut(text, i, i + 1);
  return out;
}

const TAG = new RegExp(
  '^([a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})(?:-([a-z]{4}))?(?:-([a-z]{2}|[0-9]{3}))?' +
  '((?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*)((?:-[a-wy-z0-9](?:-[a-z0-9]{2,8})+)*)' +
  '((?:-x(?:-[a-z0-9]{1,8})+)?)$',
);
const PRIVATE_USE = /^x(?:-[a-z0-9]{1,8})+$/;
const LEGACY_LANGUAGE = new Map([['iw', 'he'], ['in', 'id'], ['ji', 'yi']]);
const GRANDFATHERED = new Map([
  ['art-lojban', 'jbo'], ['en-gb-oed', 'en-gb-oxendict'], ['i-ami', 'ami'], ['i-bnn', 'bnn'],
  ['i-hak', 'hak'], ['i-klingon', 'tlh'], ['i-lux', 'lb'], ['i-navajo', 'nv'], ['i-pwn', 'pwn'],
  ['i-tao', 'tao'], ['i-tay', 'tay'], ['i-tsu', 'tsu'], ['no-bok', 'nb'], ['no-nyn', 'nn'],
  ['sgn-be-fr', 'sfb'], ['sgn-be-nl', 'vgt'], ['sgn-ch-de', 'sgg'], ['zh-guoyu', 'cmn'],
  ['zh-hakka', 'hak'], ['zh-min-nan', 'nan'], ['zh-xiang', 'hsn'],
]);
const NONSTANDARD_GRAMMAR_TAGS = new Set(['i-default', 'i-enochian', 'i-mingo']);
export const UNSPECIFIED_SCRIPTS = new Set(['Scrt', 'Zinh', 'Zyyy', 'Zzzz']);
export const RTL_SCRIPTS = new Set(('Adlm Arab Armi Avst Chrs Elym Hatr Hebr Hung Khar Lydi Mand Mani Mend Merc ' +
  'Mero Narb Nbat Nkoo Orkh Ougr Palm Phli Phlp Phnx Prti Rohg Samr Sarb Sogd Sogo Syrc Thaa Yezi').split(' '));
export const ARABIC_SCRIPT = new Set('ar bal bcc bgn ckb fa khw ks lrc mzn pnb ps sd ug ur'.split(' '));
export const LANGUAGE_SCRIPT = new Map([
  ['he', 'Hebr'], ['yi', 'Hebr'], ['arc', 'Armi'], ['dv', 'Thaa'], ['nqo', 'Nkoo'], ['rhg', 'Rohg'], ['syr', 'Syrc'],
  ['ja', 'Jpan'], ['ko', 'Kore'], ['yue', 'Hant'], ['zh', 'Hans'], ['cmn', 'Hans'], ['nan', 'Hant'],
]);
export const REGIONAL_SCRIPT = new Map([
  ['az-IR', 'Arab'], ['ku-IQ', 'Arab'], ['ku-IR', 'Arab'], ['pa-PK', 'Arab'], ['sd-IN', 'Deva'], ['uz-AF', 'Arab'],
  ['zh-HK', 'Hant'], ['zh-MO', 'Hant'], ['zh-TW', 'Hant'], ['cmn-HK', 'Hant'], ['cmn-MO', 'Hant'], ['cmn-TW', 'Hant'],
]);
export const DENSE_SCRIPT = new Map([
  ['Hans', 75], ['Hant', 75], ['Hani', 75], ['Bopo', 75],
  ['Jpan', 80], ['Hrkt', 80], ['Hira', 80], ['Kana', 80], ['Kore', 85], ['Hang', 85],
]);
export const EXPANSION = new Map([
  ['en', 100], ['de', 140], ['fi', 140], ['fr', 130], ['es', 130], ['it', 130], ['pt', 130],
  ['nl', 130], ['pl', 135], ['ru', 135], ['sv', 130],
]);

/** @typedef {{ locale: string, language: string, profileLanguage: string, script: string | null,
 *   region: string | null }} LocaleTag */

/** A tag's spelling, language, script and region; 'und' with neither for anything malformed or not a string.
 * @param {unknown} locale @returns {LocaleTag} */
export function parseTag(locale) {
  const value = typeof locale === 'string' ? apply(lower, dashes(trimmed(locale)), []) : '';
  const tag = lookup(GRANDFATHERED, value) ?? value;
  /** @type {LocaleTag} */
  const fallback = { locale: 'und', language: 'und', profileLanguage: 'und', script: null, region: null };
  if (holds(NONSTANDARD_GRAMMAR_TAGS, tag) || matches(PRIVATE_USE, tag)) {
    return { locale: tag, language: 'und', profileLanguage: 'und', script: null, region: null };
  }
  const match = run(TAG, tag);
  if (match === null) return fallback;
  const languageTag = match[1], scriptTag = match[2], regionTag = match[3];
  const variants = match[4], extensions = match[5], privateUse = match[6];
  /** @type {string[]} */ const variantIds = [], extensionIds = [];
  const variantParts = dashed(variants), extensionParts = dashed(extensions);
  for (let i = 1; i < variantParts.length; i++) push(variantIds, variantParts[i]);
  for (let i = 1; i < extensionParts.length; i++) {
    if (extensionParts[i].length === 1) push(extensionIds, extensionParts[i]);
  }
  if (repeats(variantIds) || repeats(extensionIds)) return fallback;
  const languageParts = dashed(languageTag), primary = languageParts[0];
  const language = lookup(LEGACY_LANGUAGE, primary) ?? primary;
  const script = scriptTag ? apply(upper, cut(scriptTag, 0, 1), []) + cut(scriptTag, 1) : null;
  const region = regionTag ? apply(upper, regionTag, []) : null;
  let base = language;
  for (let i = 1; i < languageParts.length; i++) base += `-${languageParts[i]}`;
  if (script) base += `-${script}`;
  if (region) base += `-${region}`;
  const extlang = languageParts.length > 1 ? languageParts[1] : undefined;
  const profileLanguage = language === 'zh' && extlang !== undefined && lookup(LANGUAGE_SCRIPT, extlang) !== undefined
    ? extlang : language;
  return { locale: base + variants + extensions + privateUse, language, profileLanguage, script, region };
}
