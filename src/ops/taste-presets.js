// A recipe is applied to a detached, frozen copy of a Stage 1 artifact, read as own data only. Every built-in a call
// leans on is taken here, at load, so one a page replaces later, or a key planted on Object.prototype or
// Array.prototype, changes no answer. Each object is described once per call however often it is met, and each of
// its keys read once; no getter runs. A proxy trap that throws refuses the artifact with a fresh TypeError, never the
// trap's own value. A list is its own data `length` from 0 to 65535, data nested past 1024 levels is refused, and so
// is an artifact of more than 1,000,000 values, so a value shared many times over cannot cost an unbounded copy.

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const protoOf = Reflect.getPrototypeOf, define = Object.defineProperty, freeze = Object.freeze;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isFinite = Number.isFinite, isInteger = Number.isInteger;
const sort = Array.prototype.sort, mapGet = Map.prototype.get, mapSet = Map.prototype.set, SavedMap = Map;
const SavedTypeError = TypeError, SavedRangeError = RangeError, OBJECT = Object.prototype, ARRAY = Array.prototype;
const MAX_LENGTH = 65535, MAX_DEPTH = 1024, MAX_VALUES = 1000000;
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Readonly<{
 *   spacingCadence: Readonly<{ withinGroup: number, betweenGroups: number }>,
 *   focalProportion: number,
 *   sheetBalance: Readonly<{ measure: number, align: 'center' | 'start' }>,
 *   densityHints?: Readonly<{ paneInsetCols: number, paneInsetRows: number }>
 * }>} Rhythm */

/** @template T @param {T} value @returns {Readonly<T>} */
function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
  }
  return Object.freeze(value);
}

/**
 * Spacing factors multiply the Stage 1 spacing unit. Measure is a share of the available inline span;
 * focal proportion is a share of that measure for the existing lead when present. TUI insets are whole cells.
 * These are preview targets subject to the surface's fit, wrapping and reading-order constraints.
 */
export const TASTE_PRESETS = freezeData(/** @satisfies {Record<string, Record<Surface, Rhythm>>} */ ({
  editorial: {
    web: {
      spacingCadence: { withinGroup: 1, betweenGroups: 2 },
      focalProportion: 0.6, sheetBalance: { measure: 0.84, align: 'center' },
    },
    email: {
      spacingCadence: { withinGroup: 1, betweenGroups: 1.5 },
      focalProportion: 0.92, sheetBalance: { measure: 0.94, align: 'center' },
    },
    tui: {
      spacingCadence: { withinGroup: 1, betweenGroups: 2 },
      focalProportion: 0.58, sheetBalance: { measure: 1, align: 'start' },
      densityHints: { paneInsetCols: 1, paneInsetRows: 0 },
    },
  },
  feature: {
    web: {
      spacingCadence: { withinGroup: 1.25, betweenGroups: 2.5 },
      focalProportion: 0.68, sheetBalance: { measure: 0.96, align: 'center' },
    },
    email: {
      spacingCadence: { withinGroup: 1, betweenGroups: 2 },
      focalProportion: 1, sheetBalance: { measure: 1, align: 'center' },
    },
    tui: {
      spacingCadence: { withinGroup: 1, betweenGroups: 3 },
      focalProportion: 0.64, sheetBalance: { measure: 1, align: 'start' },
      densityHints: { paneInsetCols: 2, paneInsetRows: 1 },
    },
  },
  compact: {
    web: {
      spacingCadence: { withinGroup: 0.75, betweenGroups: 1.25 },
      focalProportion: 0.54, sheetBalance: { measure: 0.94, align: 'start' },
    },
    email: {
      spacingCadence: { withinGroup: 0.75, betweenGroups: 1.25 },
      focalProportion: 0.86, sheetBalance: { measure: 0.98, align: 'center' },
    },
    tui: {
      spacingCadence: { withinGroup: 1, betweenGroups: 1 },
      focalProportion: 0.52, sheetBalance: { measure: 1, align: 'start' },
      densityHints: { paneInsetCols: 0, paneInsetRows: 0 },
    },
  },
}));

/** @typedef {keyof typeof TASTE_PRESETS} PresetName */

/** Defines `value` at `key` as plain data, so no prototype setter runs and no planted `get` or `set` reaches the
 * descriptor. @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** @param {unknown} name @param {unknown} surface
 * @returns {Readonly<{ name: PresetName, surface: Surface } & Rhythm>}
 */
export function resolveTastePreset(name, surface) {
  if (typeof name !== 'string' || !hasOwn(TASTE_PRESETS, name)) throw new SavedRangeError('unknown taste preset');
  if (surface !== 'web' && surface !== 'email' && surface !== 'tui') {
    throw new SavedRangeError('unknown taste surface');
  }
  const id = /** @type {PresetName} */ (name);
  return freeze({ name: id, surface, ...TASTE_PRESETS[id][surface] });
}

/** @typedef {{ value: object, list: boolean, plain: boolean, record: boolean, own: string[] | null,
 *   symbol: boolean, length: number, entries: Record<string, PropertyDescriptor | undefined>, active: boolean }} Own */
/** @typedef {{ seen: Map<object, Own>, count: number }} Copy */

/** @returns {never} */
function unreadable() {
  throw new SavedTypeError('cannot be read as JSON data');
}

/** @param {string} path @param {string} message @returns {never} */
function refuse(path, message) {
  throw new SavedTypeError(`${path}: ${message}`);
}

/** What an object is, read once per call: whether it is a list, and whether its prototype makes it JSON data.
 * @param {Copy} state @param {object} value @returns {Own} */
function inspect(state, value) {
  let info = apply(mapGet, state.seen, [value]);
  if (info !== undefined) return info;
  let list = false, proto = null;
  try {
    list = isArray(value);
    proto = protoOf(value);
  } catch {
    unreadable();
  }
  const record = proto === OBJECT || proto === null;
  info = /** @type {Own} */ ({ __proto__: null, value, list, plain: list ? proto === ARRAY : record, record,
    own: null, symbol: false, length: -1, entries: { __proto__: null }, active: false });
  apply(mapSet, state.seen, [value, info]);
  return info;
}

/** The object's own string keys, read once: sorted for a record. A list also reads its own data `length`.
 * @param {Own} info @returns {string[]} */
function keysOf(info) {
  if (info.own !== null) return info.own;
  /** @type {string[]} */ const own = [];
  try {
    const keys = ownKeys(info.value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key === 'string') put(own, own.length, key);
      else info.symbol = true;
    }
    if (info.list) {
      const entry = describe(info.value, 'length');
      const length = entry !== undefined && hasOwn(entry, 'value') ? entry.value : -1;
      // ownKeys holds `length` too: one more key than items means every item is there.
      info.length = isInteger(length) && length >= 0 && length <= MAX_LENGTH && keys.length === length + 1
        ? length : -1;
    }
  } catch {
    unreadable();
  }
  if (!info.list) apply(sort, own, []);
  info.own = own;
  return own;
}

/** An own property's descriptor, read once per object and key. @param {Own} info @param {string} key */
function entryOf(info, key) {
  if (hasOwn(info.entries, key)) return info.entries[key];
  let entry;
  try {
    entry = describe(info.value, key);
  } catch {
    unreadable();
  }
  put(info.entries, key, entry);
  return entry;
}

/** Copy the JSON data contract into frozen plain data, as copyData does, with each refusal at its path.
 * @param {Copy} state @param {unknown} value @param {string} path @param {number} depth @returns {any} */
function copy(state, value, path, depth) {
  if ((state.count += 1) > MAX_VALUES) refuse(path, `expected at most ${MAX_VALUES} values`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && isFinite(value)) return value === 0 ? 0 : value;
  if (typeof value !== 'object' && typeof value !== 'function') refuse(path, 'expected acyclic JSON data');
  const info = inspect(state, value);
  if (!info.plain || info.active) refuse(path, 'expected acyclic JSON data');
  if (depth >= MAX_DEPTH) refuse(path, `expected JSON data at most ${MAX_DEPTH} levels deep`);
  const own = keysOf(info);
  if (info.symbol) refuse(path, 'expected string keys');
  if (info.list && info.length < 0) refuse(path, 'expected a dense list');
  const count = info.list ? info.length : own.length;
  /** @type {Record<string, unknown>} */ const out = info.list ? /** @type {any} */ ([]) : {};
  info.active = true;
  for (let i = 0; i < count; i += 1) {
    const key = info.list ? '' + i : own[i];
    const entry = entryOf(info, key);
    if (entry === undefined || entry.enumerable !== true || !hasOwn(entry, 'value')) {
      refuse(path, 'expected enumerable data properties');
    }
    put(out, key, copy(state, entry.value, `${path}.${key}`, depth + 1));
  }
  info.active = false;
  return freeze(out);
}

/** Whether the artifact is a data record with at least one own enumerable key, each described once.
 * @param {Copy} state @param {unknown} checkpoint */
function nonempty(state, checkpoint) {
  if (checkpoint === null || typeof checkpoint !== 'object') return false;
  const info = inspect(state, checkpoint);
  if (!info.record) return false;
  const own = keysOf(info);
  let shown = 0;
  for (let i = 0; i < own.length; i += 1) {
    const entry = entryOf(info, own[i]);
    if (entry !== undefined && entry.enumerable === true) shown += 1;
  }
  return shown > 0;
}

/** A frozen plain record of `pairs`, each defined as data. @param {[string, unknown][]} pairs */
function frozen(pairs) {
  const out = {};
  for (let i = 0; i < pairs.length; i += 1) put(out, pairs[i][0], pairs[i][1]);
  return freeze(out);
}

/**
 * Apply a recipe as presentation data alongside a verified Stage 1 JSON artifact. Existing artifact keys,
 * including placement, reading order and field bindings, belong to the same detached snapshot in both stages.
 * Select the returned checkpoint to roll back, or use its IR to try another recipe from Stage 1.
 * @template Artifact @param {Artifact} checkpoint @param {unknown} name @param {unknown} surface
 * @returns {Readonly<{ checkpoint: Readonly<{ stage: 1, ir: Readonly<Artifact> }>,
 *   candidate: Readonly<{ stage: 2, ir: Readonly<Artifact>, recipe: ReturnType<typeof resolveTastePreset> }> }>}
 */
export function applyTastePreset(checkpoint, name, surface) {
  const recipe = resolveTastePreset(name, surface);
  const state = /** @type {Copy} */ ({ __proto__: null, seen: new SavedMap(), count: 0 });
  if (!nonempty(state, checkpoint)) throw new SavedTypeError('expected a nonempty Stage 1 artifact');
  const data = copy(state, checkpoint, 'checkpoint', 0);
  if (hasOwn(data, 'stage') && data.stage !== 1) throw new SavedTypeError('expected a Stage 1 artifact');
  if (hasOwn(data, 'surface') && (data.surface === 'mail' ? 'email' : data.surface) !== recipe.surface) {
    throw new SavedTypeError('artifact and recipe must use the same surface');
  }
  const ir = /** @type {Readonly<Artifact>} */ (data);
  return /** @type {any} */ (frozen([['checkpoint', frozen([['stage', 1], ['ir', ir]])],
    ['candidate', frozen([['stage', 2], ['ir', ir], ['recipe', recipe]])]]));
}
