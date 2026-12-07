// ADR 0008's surface IDs and representative preview sizes.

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
  if (typeof id === 'string' && Object.hasOwn(TIER1_SURFACES, id)) return /** @type {Tier1SurfaceId} */ (id);
  return undefined;
}

/** Accept exact canonical IDs and the legacy mail alias. @param {unknown} value @returns {Tier1SurfaceId} */
export function normalizeSurfaceId(value) {
  const id = resolveSurfaceId(value);
  if (id !== undefined) return id;
  const received = typeof value === 'string' ? JSON.stringify(value) : value === null ? 'null' : typeof value;
  throw new RangeError(`Unsupported Tier-1 surface ${received}. Expected web, email (alias mail), or tui.`);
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

/** Normalize an iterable of IDs into a fresh, deduplicated array in registry order. @param {unknown} values
 * @returns {Tier1SurfaceId[]} */
export function normalizeSurfaceSet(values) {
  const ids = /** @type {Iterable<unknown>} */ (values);
  if (typeof values === 'string' || typeof ids?.[Symbol.iterator] !== 'function') {
    throw new TypeError('Expected an iterable of Tier-1 surface IDs');
  }
  const seen = new Set();
  for (const id of ids) seen.add(normalizeSurfaceId(id));
  return TIER1_SURFACE_IDS.filter((id) => seen.has(id));
}
