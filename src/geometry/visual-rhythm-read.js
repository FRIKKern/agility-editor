// Own-data reads for visual-rhythm.js. A capture, its blocks and their boxes are copied as own enumerable data, each
// (object, key) asked once per call, so a shared object answers the same each time: no getter, prototype or iterator
// supplies a value, and an accessor or a proxy trap that throws is refused with a TypeError, the trap's own error
// never passed on. Built-ins are taken at load and called through the saved Reflect.apply, so a page that replaces
// one later changes no measure.
const { apply, defineProperty } = Reflect, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const isArray = Array.isArray, toSorted = Array.prototype.toSorted, trimString = String.prototype.trim;
const SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const SavedSet = Set, { has: setHas, add: setAdd } = Set.prototype;
export const SavedTypeError = TypeError, SavedRangeError = RangeError;
export const { abs, max, min } = Math, finite = Number.isFinite;

/** @typedef {(value: object, key: PropertyKey, path: string) => PropertyDescriptor | undefined} Read */

/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
const put = (target, key, value) => defineProperty(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);
/** A sorted copy, by the saved toSorted. @template T @param {readonly T[]} list @param {(a: T, b: T) => number} by
 * @returns {T[]} */
export const sorted = (list, by) => apply(toSorted, list, [by]);
/** @param {string} text @returns {string} */
export const trim = (text) => apply(trimString, text, []);
/** @template T @returns {Set<T>} */ export const newSet = () => new SavedSet();
/** @param {Set<unknown>} set @param {unknown} value @returns {boolean} */
export const setHasValue = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const setAddValue = (set, value) => apply(setAdd, set, [value]);
/** @returns {Map<unknown, unknown>} */ export const newMap = () => new SavedMap();
/** @param {Map<unknown, unknown>} map @param {unknown} key @returns {unknown} */
export const mapGetValue = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapSetValue = (map, key, value) => apply(mapSet, map, [key, value]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @returns {boolean} */
export const mapHasValue = (map, key) => apply(mapHas, map, [key]);

/** A reader for one call: each (object, key) is asked once; an accessor or a throwing trap is refused.
 * @returns {Read} */
export function reader() {
  const seen = newMap();
  return (value, key, path) => {
    let keys = /** @type {Map<unknown, unknown> | undefined} */ (mapGetValue(seen, value));
    if (keys === undefined) mapSetValue(seen, value, (keys = newMap()));
    if (mapHasValue(keys, key)) return /** @type {PropertyDescriptor | undefined} */ (mapGetValue(keys, key));
    /** @type {PropertyDescriptor | undefined} */ let entry, ok = true;
    try {
      entry = describe(value, key);
    } catch {
      ok = false;
    }
    if (!ok || (entry !== undefined && !hasOwn(entry, 'value')))
      throw new SavedTypeError(`${path} needs own data properties`);
    mapSetValue(keys, key, entry);
    return entry;
  };
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');

/** The own enumerable data at `key`, or undefined; `hidden` takes a non-enumerable one too.
 * @param {Read} read @param {unknown} value @param {string} key @param {string} path @returns {unknown} */
function field(read, value, key, path, hidden = false) {
  if (!isObject(value)) return undefined;
  const entry = read(value, key, `${path}.${key}`);
  return entry !== undefined && (hidden || entry.enumerable === true) ? entry.value : undefined;
}

/** A copy of a list's items, or null when `value` is no array or, with `want`, has another length. A hole or a
 * non-enumerable index ends the copy with undefined, which the caller refuses as no block, so a sparse list is never
 * walked hole by hole. @param {Read} read @param {unknown} value @param {string} path @param {number} [want]
 * @returns {unknown[] | null} */
export function readList(read, value, path, want) {
  let list = false;
  try {
    list = isArray(value);
  } catch {
    return null;
  }
  if (!list) return null;
  const length = field(read, value, 'length', path, true);
  if (typeof length !== 'number' || (want !== undefined && length !== want)) return null;
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < length; i++) {
    const entry = read(/** @type {object} */ (value), `${i}`, `${path}[${i}]`);
    const ok = entry !== undefined && entry.enumerable === true;
    push(items, ok ? entry.value : undefined);
    if (!ok) break;
  }
  return items;
}

/** @param {Read} read @param {unknown} value @param {string} path */
function readBox(read, value, path) {
  if (!value) return null;
  return { __proto__: null, x: field(read, value, 'x', path), y: field(read, value, 'y', path),
    w: field(read, value, 'w', path), h: field(read, value, 'h', path) };
}

/** @param {Read} read @param {unknown} value @param {string} path */
function readBlock(read, value, path) {
  if (value === null || value === undefined) return null;
  return { __proto__: null, id: field(read, value, 'id', path),
    box: readBox(read, field(read, value, 'box', path), `${path}.box`),
    emphasis: field(read, value, 'emphasis', path) };
}

/** A copy of a capture, or null when there is none; `tier1` reads its surface too.
 * @param {Read} read @param {unknown} value @param {string} path @param {boolean} [tier1]
 * @returns {import('./visual-rhythm.js').Tier1Snapshot | null} */
export function readSnapshot(read, value, path, tier1 = false) {
  if (!value) return null;
  const at = (/** @type {string} */ key) => field(read, value, key, path);
  const copy = { __proto__: null, width: at('width'), height: at('height'), fold: at('fold'), blocks: null,
    surface: tier1 ? at('surface') : undefined };
  const list = readList(read, field(read, value, 'blocks', path), `${path}.blocks`);
  if (list !== null) {
    /** @type {unknown[]} */ const blocks = [];
    for (let i = 0; i < list.length; i++) push(blocks, readBlock(read, list[i], `${path}.blocks[${i}]`));
    copy.blocks = blocks;
  }
  return /** @type {import('./visual-rhythm.js').Tier1Snapshot} */ (/** @type {unknown} */ (copy));
}

/** @param {number} value */
export const unit = (value) => max(0, min(1, value));
/** @param {number} value */
const positive = (value) => finite(value) && value > 0;
const NO_BLOCK = { __proto__: null, id: undefined, box: undefined, emphasis: undefined };

/** Validates a copied capture and clips its boxes, sorted by id.
 * @param {import('./visual-rhythm.js').Snapshot} snapshot @param {number} fold
 * @returns {import('./visual-rhythm.js').VisibleBox[]} */
export function visibleBoxes(snapshot, fold) {
  const width = snapshot.width, height = snapshot.height, blocks = snapshot.blocks;
  if (!positive(width) || !positive(height) || !positive(fold) || fold > height)
    throw new SavedRangeError('snapshot dimensions and fold must bound a positive finite extent');
  if (!blocks || !blocks.length) throw new SavedTypeError('snapshot needs a nonempty block list');
  /** @type {Set<string>} */
  const ids = newSet();
  /** @type {import('./visual-rhythm.js').VisibleBox[]} */
  const visible = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i] ?? NO_BLOCK, id = block.id, box = block.box, emphasis = block.emphasis;
    if (typeof id !== 'string' || !trim(id) || setHasValue(ids, id))
      throw new SavedTypeError('snapshot blocks need unique, nonempty ids');
    setAddValue(ids, id);
    if (!box || !finite(box.x) || !finite(box.y) || !positive(box.w) || !positive(box.h))
      throw new SavedRangeError(`invalid box for block ${id}`);
    if (emphasis !== undefined && (!finite(emphasis) || emphasis < 0 || emphasis > 1))
      throw new SavedRangeError(`emphasis for block ${id} must be in [0, 1]`);

    const x = box.x, y = box.y, w = box.w, h = box.h;
    const x0 = max(0, x), x1 = min(width, x + w);
    const y0 = max(0, y), y1 = min(height, y + h);
    const left = x0 / width, right = x1 / width, top = y0 / height, bottom = y1 / height;
    if (left >= right || top >= bottom) continue;
    const mass = emphasis === undefined
      ? ((x1 - x0) / width) * ((y1 - y0) / height)
      : emphasis * unit((x1 - x0) / w) * unit((y1 - y0) / h);
    push(visible, { id, left, right, top, bottom, mass });
  }
  return sorted(visible, (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
