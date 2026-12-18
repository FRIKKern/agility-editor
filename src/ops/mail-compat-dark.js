// Apple Mail's dark mode, as mail-compat.js checks it: both schemes declared, and every dark paint a root token
// (--bark-*, --ui-*) with a concrete value in each scheme. The head and the rules are read as own data: each
// (object, key) is described once per call, a number keyed as its string, so a rule listed twice or a list walked
// again reads nothing new. A missing field or an inherited one is absent, except a rule's mode, which must be its own
// base, dark or other; a hole, an accessor, a proxy trap's throw or a value of the wrong kind answers false and runs
// nothing. Every built-in is taken at module load, so a page that
// replaces a Map, Array, String or RegExp member changes no answer.

/** @typedef {import('./mail-compat.js').Part} Part */
/** @typedef {import('./mail-compat.js').Rule} Rule */

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const exec = RegExp.prototype.exec, lower = String.prototype.toLowerCase, trim = String.prototype.trim;
const MAX_LENGTH = 2 ** 32 - 1, REFUSED = Symbol('refused');

const THEME_TOKEN = /^--(?:bark|ui)-[\w-]+$/;
const PAINT = /^(?:background|(?:[a-z-]+-)?color|fill|stroke)$/;
const TOKEN_REF = /^var\(\s*(--[\w-]+)\s*\)$/;
const SCHEMES = /^(?:light\s+dark|dark\s+light)$/i;
const SWATCH = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch))\([\d.,%+\s/-]+\))$/i;

/** Whether `value` is a string `pattern` matches; anything else is no match and is never turned into a string.
 * @param {RegExp} pattern @param {unknown} value */
const matches = (pattern, value) => typeof value === 'string' && apply(exec, pattern, [value]) !== null;

/** The token a `var(--name)` value names, or undefined. @param {unknown} value @returns {string | undefined} */
function tokenRef(value) {
  if (typeof value !== 'string') return undefined;
  const found = apply(exec, TOKEN_REF, [value]);
  return found === null ? undefined : found[1];
}

/** A reader of own data that describes each (object, key) at most once per call; with `present`, a missing field
 * (a hole in an array) is refused instead of read as absent. @returns {(object: unknown, key: string | number,
 * present?: boolean) => unknown} */
function ownReader() {
  const objects = new SavedMap();
  return (object, key, present = false) => {
    if (object === null || (typeof object !== 'object' && typeof object !== 'function')) throw REFUSED;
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
      entry = { __proto__: null, ok, has: field !== undefined, value: ok && field ? field.value : undefined };
      apply(mapSet, fields, [k, entry]);
    }
    if (!entry.ok || (present && !entry.has)) throw REFUSED;
    return entry.value;
  };
}

/** The length of an own array, read once. @param {ReturnType<typeof ownReader>} own @param {unknown} list */
function lengthOf(own, list) {
  let array = false;
  try {
    array = isArray(list);
  } catch {}
  if (!array) throw REFUSED;
  const length = own(list, 'length');
  if (!isSafeInteger(length) || /** @type {number} */ (length) < 0 || /** @type {number} */ (length) > MAX_LENGTH) {
    throw REFUSED;
  }
  return /** @type {number} */ (length);
}

/** An attribute's value from a part's own Map, through Map.prototype.get taken at load. @param {unknown} attrs
 * @param {string} name */
function attribute(attrs, name) {
  try {
    return apply(mapGet, attrs, [name]);
  } catch {
    throw REFUSED;
  }
}

/** Hands each [name, value] of a rule's styles to `take` until it answers false; a hole in the list or in a pair
 * is refused. @param {ReturnType<typeof ownReader>} own @param {unknown} styles @param {(name: unknown,
 * value: unknown) => boolean} take */
function eachStyle(own, styles, take) {
  const length = lengthOf(own, styles);
  for (let at = 0; at < length; at += 1) {
    const entry = own(styles, at, true);
    const size = lengthOf(own, entry);
    if (!take(size > 0 ? own(entry, 0, true) : undefined, size > 1 ? own(entry, 1, true) : undefined)) return false;
  }
  return true;
}

/** A rule's own mode; a missing, hidden or unknown one is refused, never read as base. @param {ReturnType<typeof
 * ownReader>} own @param {unknown} rule */
function modeOf(own, rule) {
  const mode = own(rule, 'mode');
  if (mode !== 'base' && mode !== 'dark' && mode !== 'other') throw REFUSED;
  return mode;
}

/** @param {Part[]} head @param {Rule[] | undefined} rules */
export function safeDarkMode(head, rules) {
  try {
    return darkMode(head, rules);
  } catch {
    return false;
  }
}

/** @param {unknown} head @param {unknown} rules @returns {boolean} */
function darkMode(head, rules) {
  const own = ownReader();
  let schemes = 0, scheme = '';
  for (let at = 0, length = lengthOf(own, head); at < length; at += 1) {
    const part = own(head, at, true);
    if (own(part, 'tag') !== 'meta') continue;
    const name = attribute(own(part, 'attrs'), 'name');
    if (typeof name !== 'string' || apply(lower, name, []) !== 'color-scheme') continue;
    if (schemes++ === 0) {
      const content = attribute(own(part, 'attrs'), 'content');
      if (content !== undefined && typeof content !== 'string') return false;
      scheme = content === undefined ? '' : apply(trim, content, []);
    }
  }
  if (schemes !== 1 || !matches(SCHEMES, scheme) || rules === undefined) return false;
  const count = lengthOf(own, rules);
  const base = new SavedMap(), overrides = new SavedMap();
  for (let at = 0; at < count; at += 1) {
    const rule = own(rules, at, true);
    const mode = modeOf(own, rule);
    if (own(rule, 'selector') !== ':root' || mode === 'other') continue;
    const target = mode === 'dark' ? overrides : base;
    eachStyle(own, own(rule, 'styles'), (name, value) => {
      if (matches(THEME_TOKEN, name)) apply(mapSet, target, [name, value]);
      return true;
    });
  }
  /** @param {unknown} name */
  const token = (name) => apply(mapGet, apply(mapHas, overrides, [name]) ? overrides : base, [name]);
  let paired = false;
  for (let at = 0; at < count; at += 1) {
    const rule = own(rules, at, true);
    if (modeOf(own, rule) !== 'dark') continue;
    let color = false, background = false;
    const ok = eachStyle(own, own(rule, 'styles'), (name, value) => {
      if (!matches(PAINT, name)) return true;
      color ||= name === 'color';
      background ||= name === 'background-color' || name === 'background';
      return matches(SWATCH, token(tokenRef(value)));
    });
    if (!ok) return false;
    paired ||= color && background;
  }
  if (paired) return true;
  for (let at = 0; at < count; at += 1) {
    const rule = own(rules, at, true);
    if (modeOf(own, rule) !== 'base') continue;
    let color = false, background = false;
    const every = eachStyle(own, own(rule, 'styles'), (name, value) => {
      if (!matches(PAINT, name)) return true;
      color ||= name === 'color';
      background ||= name === 'background-color' || name === 'background';
      const ref = tokenRef(value);
      return matches(SWATCH, apply(mapGet, base, [ref])) && matches(SWATCH, apply(mapGet, overrides, [ref]));
    });
    if (color && background && every) return true;
  }
  return false;
}
