// ADR 0008's surface IDs and representative preview sizes. Every built-in a lookup uses is taken at module load, so a
// page that replaces Object.hasOwn, Set, an Array or Set member, Symbol, JSON or an error class changes no answer.

const apply = Reflect.apply, hasOwn = Object.hasOwn, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, stringify = JSON.stringify;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const SavedTypeError = TypeError, SavedRangeError = RangeError, ITERATOR = Symbol.iterator;
const setSize = /** @type {() => number} */ (describe(Set.prototype, 'size').get), setValues = Set.prototype.values;
const getPrototypeOf = Object.getPrototypeOf, setNext = getPrototypeOf(new Set().values()).next;
const MAX_LENGTH = 2 ** 32 - 1, DEPTH = 256, PROTO = Symbol('prototype');
const NOT_A_SET = 'Expected an iterable of Tier-1 surface IDs';

/** @typedef {'web' | 'email' | 'tui'} Tier1SurfaceId */
/** @typedef {'web' | 'mail' | 'tui'} LegacySurfaceId */
/** @typedef {Tier1SurfaceId | LegacySurfaceId} SurfaceIdInput */
/** @typedef {Readonly<{ canonicalAuthoring: boolean, fieldBinding: boolean, inlineNewField: boolean }>}
 * SurfaceCapabilities */
/**
 * A preview preset and its aspect-ratio kin. Width and height use the same unit. Only fixed heights are specified.
 * @typedef {Readonly<{
 *   id: 'wide' | 'compact' | 'desktop' | 'mobile' | 'narrow', kin: 'wide' | 'sheet' | 'compact',
 *   unit: 'px' | 'cells', width: number, height?: number
 * }>} SurfaceViewport
 */
/** @typedef {Readonly<{
 *   id: Tier1SurfaceId, legacyId: LegacySurfaceId, layoutMode: 'freeform-grid' | 'linear-flow' | 'cell-grid',
 *   capabilities: SurfaceCapabilities, viewports: readonly SurfaceViewport[]
 * }>} Tier1Surface */

/** @param {Tier1Surface} surface @returns {Tier1Surface} */
function defineSurface(surface) {
  return Object.freeze({
    ...surface,
    capabilities: Object.freeze(surface.capabilities),
    viewports: Object.freeze(surface.viewports.map((viewport) => Object.freeze(viewport))),
  });
}

/** @type {Readonly<Record<Tier1SurfaceId, Tier1Surface>>} */
export const TIER1_SURFACES = Object.freeze({
  web: defineSurface({
    id: 'web', legacyId: 'web', layoutMode: 'freeform-grid',
    capabilities: { canonicalAuthoring: true, fieldBinding: true, inlineNewField: true },
    viewports: [
      { id: 'wide', kin: 'wide', unit: 'px', width: 1440 },
      { id: 'compact', kin: 'compact', unit: 'px', width: 360 },
    ],
  }),
  email: defineSurface({
    id: 'email', legacyId: 'mail', layoutMode: 'linear-flow',
    capabilities: { canonicalAuthoring: false, fieldBinding: true, inlineNewField: false },
    viewports: [
      { id: 'desktop', kin: 'sheet', unit: 'px', width: 600 },
      { id: 'mobile', kin: 'compact', unit: 'px', width: 360 },
    ],
  }),
  tui: defineSurface({
    id: 'tui', legacyId: 'tui', layoutMode: 'cell-grid',
    capabilities: { canonicalAuthoring: false, fieldBinding: true, inlineNewField: true },
    viewports: [
      { id: 'wide', kin: 'wide', unit: 'cells', width: 160, height: 48 },
      { id: 'narrow', kin: 'compact', unit: 'cells', width: 80 },
    ],
  }),
});

export const TIER1_SURFACE_IDS = Object.freeze(/** @type {Tier1SurfaceId[]} */ (Object.keys(TIER1_SURFACES)));

/** @param {unknown} value @returns {Tier1SurfaceId | undefined} */
function resolveSurfaceId(value) {
  const id = value === TIER1_SURFACES.email.legacyId ? 'email' : value;
  if (typeof id === 'string' && hasOwn(TIER1_SURFACES, id)) return /** @type {Tier1SurfaceId} */ (id);
  return undefined;
}

/** Accept exact canonical IDs and the legacy mail alias. @param {unknown} value @returns {Tier1SurfaceId} */
export function normalizeSurfaceId(value) {
  const id = resolveSurfaceId(value);
  if (id !== undefined) return id;
  const received = typeof value === 'string' ? stringify(value) : value === null ? 'null' : typeof value;
  throw new SavedRangeError(`Unsupported Tier-1 surface ${received}. Expected web, email (alias mail), or tui.`);
}

/** @param {unknown} value @returns {LegacySurfaceId} */
export function toLegacySurfaceId(value) {
  return describeTier1Surface(value).legacyId;
}

/** Check whether a value resolves to a Tier-1 surface, including mail. @param {unknown} value
 * @returns {value is SurfaceIdInput} */
export function isTier1Surface(value) {
  return resolveSurfaceId(value) !== undefined;
}

/** @param {unknown} value @returns {Tier1Surface} */
export function describeTier1Surface(value) {
  return TIER1_SURFACES[normalizeSurfaceId(value)];
}

const refused = () => new SavedTypeError(NOT_A_SET);

/**
 * A reader of own data that describes each (object, key) at most once, a number keyed as the string that names it.
 * An absent key reads as undefined and never as a prototype's; an accessor or a trap's throw refuses the collection.
 * With a `depth`, an absent key is looked for on up to that many prototypes, each read as data the same way and each
 * object's prototype asked for once: how an iterator's members are found without running a getter.
 * @returns {(object: object, key: string | number | symbol, depth?: number) => unknown}
 */
function ownReader() {
  const objects = new SavedMap();
  /** @param {object} object @param {string | symbol} k @param {() => any} ask */
  const remember = (object, k, ask) => {
    let fields = apply(mapGet, objects, [object]);
    if (fields === undefined) apply(mapSet, objects, [object, fields = new SavedMap()]);
    let entry = apply(mapGet, fields, [k]);
    if (entry === undefined) {
      let field = null;
      try {
        field = ask();
      } catch {}
      const ok = field === undefined || (field !== null && hasOwn(field, 'value'));
      entry = { __proto__: null, ok, has: !!field, value: ok && field ? field.value : undefined };
      apply(mapSet, fields, [k, entry]);
    }
    if (!entry.ok) throw refused();
    return entry;
  };
  /** @type {(object: object, key: string | number | symbol, depth?: number) => unknown} */
  const read = (object, key, depth = 0) => {
    const k = typeof key === 'number' ? '' + key : key;
    const entry = remember(object, k, () => describe(object, k));
    if (entry.has || depth <= 0) return entry.value;
    const proto = remember(object, PROTO, () => ({ __proto__: null, value: getPrototypeOf(object) })).value;
    return proto === null ? undefined : read(/** @type {object} */ (proto), k, depth - 1);
  };
  return read;
}

/** @param {object} values @returns {boolean} */
function isSet(values) {
  try {
    apply(setSize, values, []);
    return true;
  } catch {
    return false;
  }
}

/** Ends an iterator left early, as for-of does, its `return` read as data; its own error gives way to the one that
 * ended it. @param {object} it @param {ReturnType<typeof ownReader>} own */
function close(it, own) {
  try {
    const end = own(it, 'return', DEPTH);
    if (typeof end === 'function') apply(end, it, []);
  } catch {}
}

/**
 * Hands each item of `values` to `take`. An array is read as its own data: its length and each index once, a hole as
 * undefined. A Set gives its own entries through members taken at load. Any other iterable runs its own protocol:
 * its Symbol.iterator, next and return are read as data (own or a prototype's, never a getter), and each step's result
 * as own data afresh (an iterator may reuse one result object). Every refusal once the iterator is in hand closes it,
 * but for a throw from its own next, which for-of leaves unclosed too.
 * @param {object} values @param {(item: unknown) => void} take
 */
function eachItem(values, take) {
  let list;
  try {
    list = isArray(values);
  } catch {
    throw refused();
  }
  if (list) {
    const own = ownReader(), length = own(values, 'length');
    if (!isSafeInteger(length) || /** @type {number} */ (length) < 0 || /** @type {number} */ (length) > MAX_LENGTH) {
      throw refused();
    }
    for (let at = 0; at < /** @type {number} */ (length); at += 1) take(own(values, at));
    return;
  }
  if (isSet(values)) {
    const it = apply(setValues, values, []);
    for (let step = apply(setNext, it, []); !step.done; step = apply(setNext, it, [])) take(step.value);
    return;
  }
  const own = ownReader();
  let it, next;
  try {
    const method = own(values, ITERATOR, DEPTH);
    if (typeof method !== 'function') throw refused();
    it = apply(method, values, []);
  } catch {
    throw refused();
  }
  if (it === null || (typeof it !== 'object' && typeof it !== 'function')) throw refused();
  try {
    next = own(it, 'next', DEPTH);
    if (typeof next !== 'function') throw refused();
  } catch (error) {
    close(it, own);
    throw error;
  }
  for (;;) {
    let step;
    try {
      step = apply(next, it, []);
    } catch {
      throw refused();
    }
    try {
      if (step === null || (typeof step !== 'object' && typeof step !== 'function')) throw refused();
      const fields = ownReader();
      if (fields(step, 'done')) return;
      take(fields(step, 'value'));
    } catch (error) {
      close(it, own);
      throw error;
    }
  }
}

/** @param {unknown} value @returns {PropertyDescriptor} */
const item = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** Normalize an iterable of IDs into a fresh, deduplicated array in registry order. @param {unknown} values
 * @returns {Tier1SurfaceId[]} */
export function normalizeSurfaceSet(values) {
  // A string, a number or any other primitive is no collection of IDs.
  if (values === null || (typeof values !== 'object' && typeof values !== 'function')) throw refused();
  const seen = { __proto__: null };
  eachItem(values, (id) => { seen[normalizeSurfaceId(id)] = true; });
  /** @type {Tier1SurfaceId[]} */ const ids = [];
  for (let at = 0; at < TIER1_SURFACE_IDS.length; at += 1) {
    const id = TIER1_SURFACE_IDS[at];
    if (seen[id] === true) define(ids, ids.length, item(id));
  }
  return ids;
}
