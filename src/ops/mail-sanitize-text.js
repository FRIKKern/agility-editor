// The String, RegExp, Set, Map, Math, Number, Object and URL work mail-sanitize.js does, on built-ins taken here at
// load, so a page that replaces one of their members later changes no answer. A match is read by its own index, never
// destructured or spread; a list is grown by its own length and joined by an indexed loop, so no Array.prototype
// member or iterator runs; a URL's parts come from the saved URL getters.
import { append, apply, construct, put } from './mail-sanitize-read.js';

const GLOBAL = globalThis, StringProto = GLOBAL.String.prototype, SavedSet = GLOBAL.Set, SavedMap = GLOBAL.Map;
const exec = GLOBAL.RegExp.prototype.exec, SavedRegExp = GLOBAL.RegExp, SavedURL = GLOBAL.URL;
const canParse = SavedURL.canParse;
const slice = StringProto.slice, trim = StringProto.trim, trimEnd = StringProto.trimEnd;
const toLower = StringProto.toLowerCase, startsWith = StringProto.startsWith, endsWith = StringProto.endsWith;
const indexOf = StringProto.indexOf, setHas = SavedSet.prototype.has, mapGet = SavedMap.prototype.get;
const mapHas = SavedMap.prototype.has, describe = GLOBAL.Reflect.getOwnPropertyDescriptor;
/** @param {string} key */
const getter = (key) => /** @type {() => string} */ (/** @type {PropertyDescriptor} */ (
  describe(SavedURL.prototype, key)).get);
const username = getter('username'), password = getter('password'), origin = getter('origin');
export const fromCodePoint = GLOBAL.String.fromCodePoint, toNumber = GLOBAL.Number, max = GLOBAL.Math.max;
export const freeze = GLOBAL.Object.freeze;
export { append, apply, put };

/** The match of `pattern` in `text`, by the saved exec. @param {RegExp} pattern @param {string} text
 * @returns {RegExpExecArray | null} */
export const run = (pattern, text) => apply(exec, pattern, [text]);
/** Whether `pattern` matches `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const hit = (pattern, text) => run(pattern, text) !== null;
/** The match of a sticky or global `pattern` at `offset`. @param {RegExp} pattern @param {string} text
 * @param {number} offset */
export function at(pattern, text, offset) {
  pattern.lastIndex = offset;
  return run(pattern, text);
}
/** A new RegExp from a source string, by the saved constructor. @param {string} source @param {string} flags */
export const regExp = (source, flags) => /** @type {RegExp} */ (construct(SavedRegExp, [source, flags]));
/** @param {string} text @param {number} start @param {number} [end] @returns {string} */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text @returns {string} */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text @returns {string} */
export const trimmedEnd = (text) => apply(trimEnd, text, []);
/** @param {string} text @returns {string} */
export const lower = (text) => apply(toLower, text, []);
/** @param {string} text @param {string} start @param {number} [from] @returns {boolean} */
export const opens = (text, start, from = 0) => apply(startsWith, text, [start, from]);
/** @param {string} text @param {string} end @returns {boolean} */
export const closes = (text, end) => apply(endsWith, text, [end]);
/** @param {string} text @param {string} part @param {number} from @returns {number} */
export const find = (text, part, from) => apply(indexOf, text, [part, from]);
/** Whether the saved Set holds `key`. @param {Set<string>} set @param {unknown} key @returns {boolean} */
export const holds = (set, key) => apply(setHas, set, [key]);
/** The saved Map's value at `key`. @template V @param {Map<string, V>} map @param {unknown} key
 * @returns {V | undefined} */
export const lookup = (map, key) => apply(mapHas, map, [key]) ? apply(mapGet, map, [key]) : undefined;

/** `text` with every match of the global `pattern` replaced by what `change` makes of it, as String's replace does.
 * @param {RegExp} pattern @param {string} text @param {(match: RegExpExecArray) => string} change */
export function replaced(pattern, text, change) {
  let out = '', last = 0;
  pattern.lastIndex = 0;
  for (let match = run(pattern, text); match !== null; match = run(pattern, text)) {
    out += cut(text, last, match.index) + change(match);
    last = match.index + match[0].length;
    if (match[0].length === 0) pattern.lastIndex++;
  }
  return out + cut(text, last);
}

/** Every match of the global `pattern` in `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export function matchesOf(pattern, text) {
  /** @type {RegExpExecArray[]} */ const out = [];
  pattern.lastIndex = 0;
  for (let match = run(pattern, text); match !== null; match = run(pattern, text)) {
    append(out, match);
    if (match[0].length === 0) pattern.lastIndex++;
  }
  return out;
}

/** The strings of one of this module's own lists, joined by `between`, by an indexed loop.
 * @param {string[]} list @param {string} between */
export function joined(list, between) {
  let out = '';
  for (let i = 0; i < list.length; i++) out += i ? between + list[i] : list[i];
  return out;
}

/** Whether the saved URL parser accepts `value`. @param {string} value @returns {boolean} */
export const parses = (value) => apply(canParse, SavedURL, [value]);

/** A URL's username, password and origin, by the saved constructor and getters; it throws as `new URL` does.
 * @param {string} value */
export function urlParts(value) {
  const url = construct(SavedURL, [value]);
  return { __proto__: null, username: apply(username, url, []), password: apply(password, url, []),
    origin: apply(origin, url, []) };
}
