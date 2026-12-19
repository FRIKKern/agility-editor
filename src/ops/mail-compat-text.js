// The built-ins mail-compat.js reads its HTML with, each taken once at module load, so a page that later replaces a
// String, RegExp, Array, Map or Set member, Number, TextEncoder or an array iterator changes no answer. Lists are
// built by index and cut by length, never by push, pop, splice, spread, destructuring or a live iterator; text is cut
// and searched through saved String and RegExp members; and one call's work is charged to one budget, whose stop is
// that call's own token, so no other error passes for it and no catch inside the call swallows it.

const apply = Reflect.apply, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const exec = RegExp.prototype.exec, SavedRegExp = RegExp, toNumber = Number;
const sliceText = String.prototype.slice, indexOf = String.prototype.indexOf;
const lower = String.prototype.toLowerCase, trim = String.prototype.trim, trimEnd = String.prototype.trimEnd;
const charCodeAt = String.prototype.charCodeAt;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

export { hasOwn, toNumber };

/** The most tokens, attributes, rules, declarations and visited parts one call reads. */
export const MAX_STEPS = 1_000_000;

/** One call's budget: the steps it has taken and its own stop. @typedef {{ steps: number, stop: object }} Budget */

/** @type {Budget | null} */
let current = null;

/** Runs `body` with a fresh budget; answers `stopped()` when that budget runs out. Any other error passes through.
 * @template T @param {() => T} body @param {() => T} stopped @returns {T} */
export function withBudget(body, stopped) {
  const outer = current, budget = { __proto__: null, steps: 0, stop: { __proto__: null } };
  current = budget;
  try {
    return body();
  } catch (error) {
    if (error === budget.stop) return stopped();
    throw error;
  } finally {
    current = outer;
  }
}

/** Charges `steps` to the running call's budget, stopping it past MAX_STEPS. @param {number} [steps] */
export function charge(steps = 1) {
  if (current === null) return;
  current.steps += steps;
  if (current.steps > MAX_STEPS) throw current.stop;
}

/** The match of `pattern` in `text` through the exec taken at load, or null.
 * @param {RegExp} pattern @param {string} text @returns {RegExpExecArray | null} */
export const run = (pattern, text) => apply(exec, pattern, [text]);

/** Whether `value` is a string `pattern` matches; anything else is no match and is never turned into a string.
 * @param {RegExp} pattern @param {unknown} value */
export const matches = (pattern, value) => typeof value === 'string' && run(pattern, value) !== null;

/** A new RegExp, from the constructor taken at load. @param {string} source @param {string} flags */
export const pattern = (source, flags) => new SavedRegExp(source, flags);

/** @param {string} text @param {number} from @param {number} [to] @returns {string} */
export const cut = (text, from, to = text.length) => apply(sliceText, text, [from, to]);
/** @param {string} text @param {string} part @param {number} [from] @returns {number} */
export const find = (text, part, from = 0) => apply(indexOf, text, [part, from]);
/** @param {string} text @returns {string} */
export const lowered = (text) => apply(lower, text, []);
/** @param {string} text @returns {string} */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text @returns {string} */
export const trimmedEnd = (text) => apply(trimEnd, text, []);

/** `text` without its first match of the non-global `re`. @param {RegExp} re @param {string} text */
export function stripOnce(re, text) {
  const match = run(re, text);
  return match === null ? text : cut(text, 0, match.index) + cut(text, match.index + match[0].length);
}

/** `text` with every match of the global `re` replaced by what `replace` answers for it.
 * @param {RegExp} re @param {string} text @param {(found: string) => string} replace */
export function replaceEach(re, text, replace) {
  let out = '', last = 0;
  re.lastIndex = 0;
  for (let match = run(re, text); match !== null; match = run(re, text)) {
    charge();
    const found = match[0];
    out += cut(text, last, match.index) + replace(found);
    last = match.index + found.length;
    if (found === '') re.lastIndex = last + 1;
  }
  return out + cut(text, last);
}

/** Puts `item` at the end of a list built here, as plain data. @template T @param {T[]} list @param {T} item */
export function append(list, item) {
  apply(define, undefined, [list, list.length, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value: item, writable: true, enumerable: true, configurable: true })]);
}

/** The items of a list built here from `from` on, as a new list. @template T @param {T[]} list @param {number} from */
export function tail(list, from) {
  /** @type {T[]} */ const out = [];
  for (let at = from; at < list.length; at++) append(out, list[at]);
  return out;
}

/** A Map built from the constructor taken at load, with no entries. @returns {Map<unknown, unknown>} */
export const newMap = () => new SavedMap();
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapAt = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapHolds = (map, key) => apply(mapHas, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapPut = (map, key, value) => { apply(mapSet, map, [key, value]); };

/** A name set with no prototype, so 'constructor' or a planted Object.prototype key is never a member.
 * @param {string} names Space-separated. @returns {Record<string, true>} */
export function nameSet(names) {
  /** @type {Record<string, true>} */ const set = { __proto__: null };
  for (let from = 0; from <= names.length;) {
    const space = find(names, ' ', from), end = space < 0 ? names.length : space;
    set[cut(names, from, end)] = true;
    from = end + 1;
  }
  return set;
}

/** The UTF-8 length of `text`, as TextEncoder counts it: a lone surrogate is three bytes (U+FFFD).
 * @param {string} text */
export function utf8Bytes(text) {
  let bytes = 0;
  for (let at = 0; at < text.length; at++) {
    const unit = apply(charCodeAt, text, [at]);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit < 0xdc00 && at + 1 < text.length) {
      const next = apply(charCodeAt, text, [at + 1]);
      if (next >= 0xdc00 && next < 0xe000) {
        bytes += 4;
        at++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}
