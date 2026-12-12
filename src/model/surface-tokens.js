// Tier-1 Spine geometry and measure. Pixel sizes and terminal cells have separate limits.

/** @typedef {import('./surface-id.js').Tier1SurfaceId} SurfaceId */
/** @typedef {import('./surface-id.js').Tier1Surface['layoutMode']} LayoutMode */
/** @typedef {import('./surface-id.js').SurfaceViewport['unit']} Unit */
/** @typedef {readonly [body: number, heading: number, display: number]} TypographyScale */
/** @typedef {readonly [narrow: number, wide: number]} ColumnCaps */
/** @typedef {Readonly<{
 *   layoutMode: LayoutMode, unit: Unit, spacingStep: number, typographyScale: TypographyScale,
 *   lineHeightRatio: number, measure: number, maxWidth?: number, columnCaps?: ColumnCaps
 * }>} SurfaceTokens */
/** @typedef {Partial<SurfaceTokens>} SurfaceTokenOverride */
/** @typedef {keyof SurfaceTokens} TokenKey */
/** @typedef {SurfaceTokens[TokenKey]} TokenValue */
/** @typedef {Readonly<{ key: TokenKey, left: TokenValue, right: TokenValue }>} TokenDifference */

/** @type {Readonly<Record<SurfaceId, SurfaceTokens>>} */
const PROFILES = Object.freeze({
  web: Object.freeze({
    layoutMode: 'freeform-grid', unit: 'px', spacingStep: 8,
    typographyScale: Object.freeze(/** @type {const} */ ([16, 24, 32])),
    lineHeightRatio: 1.5, measure: 720, maxWidth: 1440,
  }),
  email: Object.freeze({
    layoutMode: 'linear-flow', unit: 'px', spacingStep: 4,
    typographyScale: Object.freeze(/** @type {const} */ ([16, 24, 28])),
    lineHeightRatio: 1.5, measure: 560, maxWidth: 600,
  }),
  tui: Object.freeze({
    layoutMode: 'cell-grid', unit: 'cells', spacingStep: 1,
    typographyScale: Object.freeze(/** @type {const} */ ([1, 1, 1])),
    lineHeightRatio: 1, measure: 80, columnCaps: Object.freeze(/** @type {const} */ ([80, 120])),
  }),
});

/** @param {unknown} id @returns {SurfaceId} */
function normalizeId(id) {
  if (id === 'mail') return 'email';
  if (id === 'web' || id === 'email' || id === 'tui') return id;
  throw new RangeError('Expected web, email (alias mail), or tui.');
}

/** @param {unknown} surfaceId @returns {SurfaceTokens} */
export function getSurfaceTokens(surfaceId) {
  return PROFILES[normalizeId(surfaceId)];
}

/** @param {unknown} value @param {string} path @returns {string[]} */
function dataKeys(value, path) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${path} must be a plain object.`);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new TypeError(`${path} must be a plain object.`);
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== 'string')) throw new TypeError(`${path} must use string keys.`);
  return /** @type {string[]} */ (keys).sort();
}

/** @param {unknown} object @param {string | number} key @param {string} path @returns {unknown} */
function readData(object, key, path) {
  const field = Object.getOwnPropertyDescriptor(object, key);
  if (!field?.enumerable || !Object.hasOwn(field, 'value')) {
    throw new TypeError(`${path} must have enumerable own data properties.`);
  }
  return field.value;
}

/** @param {unknown} value @param {2 | 3} size @param {string} key */
function readTuple(value, size, key) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    throw new TypeError(`${key} must be a standard array.`);
  }
  // Check length before enumerating keys. Only the fixed number of slots can be visited.
  if (Object.getOwnPropertyDescriptor(value, 'length')?.value !== size) {
    throw new RangeError(`${key} must contain exactly ${size} entries.`);
  }
  const entries = Array.from({ length: size }, (_, index) => readData(value, index, key));
  if (Reflect.ownKeys(value).length !== size + 1) {
    throw new TypeError(`${key} must contain only indexed entries.`);
  }
  return entries;
}

/** @param {unknown} value @param {number} min @param {number} max @param {string} key @param {boolean} [whole] */
function bounded(value, min, max, key, whole = true) {
  if (typeof value !== 'number') throw new TypeError(`${key} must be a number.`);
  if (!Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
    throw new RangeError(`${key} must be ${whole ? 'a whole number' : 'finite'} from ${min} to ${max}.`);
  }
  return value;
}

/** @param {unknown} value @param {SurfaceId} id @returns {TypographyScale} */
function typographyScale(value, id) {
  const min = id === 'tui' ? 1 : 8;
  const max = id === 'tui' ? 1 : id === 'email' ? 72 : 96;
  const [body, heading, display] = readTuple(value, 3, 'typographyScale')
    .map((size, index) => bounded(size, min, max, `typographyScale[${index}]`));
  if (body > heading || heading > display) throw new RangeError('typographyScale must be nondecreasing.');
  return Object.freeze([body, heading, display]);
}

/** @param {unknown} value @returns {ColumnCaps} */
function columnCaps(value) {
  const [first, second] = readTuple(value, 2, 'columnCaps');
  const [narrowMax, wideMax] = PROFILES.tui.columnCaps;
  const narrow = bounded(first, 1, narrowMax, 'columnCaps[0]');
  const wide = bounded(second, narrow, wideMax, 'columnCaps[1]');
  return Object.freeze([narrow, wide]);
}

/** @param {TokenKey} key @param {unknown} value @param {SurfaceId} id @returns {TokenValue} */
function validateToken(key, value, id) {
  const profile = PROFILES[id];
  switch (key) {
    case 'layoutMode':
      if (value === profile.layoutMode) return profile.layoutMode;
      if (id === 'web' && value === 'linear-flow') return value;
      throw new RangeError(`Unsupported layoutMode for ${id}.`);
    case 'unit':
      if (value === profile.unit) return profile.unit;
      throw new RangeError(`Unsupported unit for ${id}.`);
    case 'spacingStep':
      return bounded(value, 1, id === 'tui' ? 8 : 32, key);
    case 'typographyScale':
      return typographyScale(value, id);
    case 'lineHeightRatio':
      return bounded(value, 1, id === 'tui' ? 1 : 2, key, false);
    case 'measure':
      return bounded(value, 1, id === 'tui' ? profile.columnCaps[0] : profile.maxWidth, key);
    case 'maxWidth':
      return bounded(value, 1, profile.maxWidth, key);
    case 'columnCaps':
      return columnCaps(value);
  }
}

/**
 * Validate a partial token record and return a frozen copy. Sizes are whole pixels or cells, and the
 * line height ratio is unitless. Measure must fit the effective width or narrow column cap.
 * @param {unknown} surfaceId @param {unknown} overrides @returns {SurfaceTokenOverride}
 */
export function validateSurfaceTokenOverride(surfaceId, overrides) {
  const id = normalizeId(surfaceId);
  const profile = PROFILES[id];
  const path = `${id} overrides`;
  const entries = dataKeys(overrides, path).map((key) => {
    if (!Object.hasOwn(profile, key)) throw new RangeError(`Unknown token ${key} for ${id}.`);
    return [key, validateToken(/** @type {TokenKey} */ (key), readData(overrides, key, path), id)];
  });
  const patch = /** @type {SurfaceTokenOverride} */ (Object.fromEntries(entries));
  const effective = { ...profile, ...patch };
  if (effective.measure > (id === 'tui' ? effective.columnCaps[0] : effective.maxWidth)) {
    throw new RangeError('measure must fit the effective width or narrow column cap.');
  }
  return Object.freeze(patch);
}

/** @param {unknown} overrides @returns {Map<SurfaceId, SurfaceTokenOverride>} */
function readOverrides(overrides) {
  const keys = dataKeys(overrides, 'Surface overrides');
  if (keys.includes('email') && keys.includes('mail')) {
    throw new RangeError('Use one key for Email overrides, email or mail.');
  }
  return new Map(keys.map((key) => {
    const id = normalizeId(key);
    return [id, validateSurfaceTokenOverride(id, readData(overrides, key, 'Surface overrides'))];
  }));
}

/** @param {TokenValue} left @param {TokenValue} right */
function sameToken(left, right) {
  if (left === right) return true;
  return Array.isArray(left) && Array.isArray(right) &&
    left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * Compare effective tokens by ascending key. Override records are keyed by surface ID.
 * Every override is validated. A token absent on one surface has undefined on that side.
 * @param {unknown} leftSurfaceId @param {unknown} rightSurfaceId @param {unknown} [overrides]
 * @returns {readonly TokenDifference[]}
 */
export function diffSurfaceTokenProfiles(leftSurfaceId, rightSurfaceId, overrides = {}) {
  const leftId = normalizeId(leftSurfaceId);
  const rightId = normalizeId(rightSurfaceId);
  const patches = readOverrides(overrides);
  const left = { ...PROFILES[leftId], ...patches.get(leftId) };
  const right = { ...PROFILES[rightId], ...patches.get(rightId) };
  const keys = /** @type {TokenKey[]} */ ([...new Set([...Object.keys(left), ...Object.keys(right)])].sort());
  /** @type {TokenDifference[]} */ const differences = [];
  for (const key of keys) {
    const before = Object.hasOwn(left, key) ? left[key] : undefined;
    const after = Object.hasOwn(right, key) ? right[key] : undefined;
    if (!sameToken(before, after)) differences.push(Object.freeze({ key, left: before, right: after }));
  }
  return Object.freeze(differences);
}
