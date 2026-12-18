// ADR 0008's target capabilities and translation bounds across both surface tiers.

/** @typedef {'web' | 'email' | 'tui' | 'markdown-svg' | 'pdf-print' | 'docx' | 'epub'} SurfaceId */
/** @typedef {'freeform-grid' | 'linear-flow' | 'cell-grid' | 'fixed-page' | 'reflowable'} LayoutMode */
/** @typedef {'viewport-width' | 'fluid-sheet' | 'terminal-columns' | 'reader-reflow' | 'page-size'} BreakpointModel */
/** @typedef {'native-controls' | 'links-only' | 'keyboard-controls' | 'static'} ActionMode */
/** @typedef {'theme-tokens' | 'client-dependent' | 'terminal-palette' | 'asset-variants' | 'fixed' | 'reader-theme'}
 * DarkModeModel */
/** @typedef {Readonly<{ nativeProse: boolean, selectiveSvgOnly: boolean }>} ProseBounds */
/** @typedef {Readonly<{
 *   id: SurfaceId, tier: 1 | 2,
 *   layout: Readonly<{ mode: LayoutMode, grid: boolean, paginated: boolean }>,
 *   breakpoints: Readonly<{ model: BreakpointModel }>,
 *   media: Readonly<{ rasterImages: boolean, svgImages: boolean, halfBlockArt: boolean }>,
 *   actions: Readonly<{ mode: ActionMode, links: boolean, controls: boolean }>,
 *   darkMode: Readonly<{ model: DarkModeModel, tokens: boolean }>,
 *   stage1: typeof SAFE_CHECKPOINT,
 *   stage2: typeof CREATIVE_ENDEAVOUR & ProseBounds
 * }>} SurfaceCapabilities */

// Visual structure covers rhythm, typography, spacing, focal balance, and contrast.
const SAFE_CHECKPOINT = Object.freeze({
  deterministic: true,
  reversible: true,
  publishable: true,
  readable: true,
  visualStructure: true,
  readingOrder: true,
  headingHierarchy: true,
  fieldBindings: true,
});

const CREATIVE_ENDEAVOUR = Object.freeze({
  requiresCheckpoint: true,
  inspectBesideWeb: true,
  preserveContent: true,
  preserveReadingOrder: true,
  preserveHeadingHierarchy: true,
  preserveFieldBindings: true,
  allowNonessentialFlourishOmission: true,
  allowNativeReinterpretation: true,
});

/** @param {Omit<SurfaceCapabilities, 'stage1' | 'stage2'>} target
 * @param {Partial<ProseBounds>} [bounds] @returns {SurfaceCapabilities} */
function defineSurface(target, bounds = {}) {
  return Object.freeze({
    ...target,
    layout: Object.freeze(target.layout),
    breakpoints: Object.freeze(target.breakpoints),
    media: Object.freeze(target.media),
    actions: Object.freeze(target.actions),
    darkMode: Object.freeze(target.darkMode),
    stage1: SAFE_CHECKPOINT,
    stage2: Object.freeze({ ...CREATIVE_ENDEAVOUR, nativeProse: false, selectiveSvgOnly: false, ...bounds }),
  });
}

// Capabilities describe the target policy. Client-dependent features still need a readable fallback.
// Pagination describes authored pages. Reader-controlled pagination belongs to the reflow model.
// Links are native hyperlinks. Controls are surface-native actions beyond following a hyperlink.
// PDF/print uses the shared printable baseline. Terminal half-block art refines the Stage 1 media card.
// Markdown starts as native prose. Stage 2 can add SVG artwork selectively alongside it.
// Dark-mode tokens govern the document, while reader themes and artwork variants are host or asset choices.
/** @type {Readonly<Record<SurfaceId, SurfaceCapabilities>>} */
const SURFACES = Object.freeze({
  web: defineSurface({
    id: 'web', tier: 1,
    layout: { mode: 'freeform-grid', grid: true, paginated: false },
    breakpoints: { model: 'viewport-width' },
    media: { rasterImages: true, svgImages: true, halfBlockArt: false },
    actions: { mode: 'native-controls', links: true, controls: true },
    darkMode: { model: 'theme-tokens', tokens: true },
  }),
  email: defineSurface({
    id: 'email', tier: 1,
    layout: { mode: 'linear-flow', grid: false, paginated: false },
    breakpoints: { model: 'fluid-sheet' },
    media: { rasterImages: true, svgImages: false, halfBlockArt: false },
    actions: { mode: 'links-only', links: true, controls: false },
    darkMode: { model: 'client-dependent', tokens: true },
  }),
  tui: defineSurface({
    id: 'tui', tier: 1,
    layout: { mode: 'cell-grid', grid: true, paginated: false },
    breakpoints: { model: 'terminal-columns' },
    media: { rasterImages: false, svgImages: false, halfBlockArt: true },
    actions: { mode: 'keyboard-controls', links: false, controls: true },
    darkMode: { model: 'terminal-palette', tokens: false },
  }),
  'markdown-svg': defineSurface({
    id: 'markdown-svg', tier: 2,
    layout: { mode: 'linear-flow', grid: false, paginated: false },
    breakpoints: { model: 'reader-reflow' },
    media: { rasterImages: true, svgImages: true, halfBlockArt: false },
    actions: { mode: 'links-only', links: true, controls: false },
    darkMode: { model: 'asset-variants', tokens: false },
  }, { nativeProse: true, selectiveSvgOnly: true }),
  'pdf-print': defineSurface({
    id: 'pdf-print', tier: 2,
    layout: { mode: 'fixed-page', grid: false, paginated: true },
    breakpoints: { model: 'page-size' },
    media: { rasterImages: true, svgImages: false, halfBlockArt: false },
    actions: { mode: 'static', links: false, controls: false },
    darkMode: { model: 'fixed', tokens: false },
  }),
  docx: defineSurface({
    id: 'docx', tier: 2,
    layout: { mode: 'linear-flow', grid: false, paginated: true },
    breakpoints: { model: 'page-size' },
    media: { rasterImages: true, svgImages: false, halfBlockArt: false },
    actions: { mode: 'links-only', links: true, controls: false },
    darkMode: { model: 'reader-theme', tokens: false },
  }, { nativeProse: true }),
  epub: defineSurface({
    id: 'epub', tier: 2,
    layout: { mode: 'reflowable', grid: false, paginated: false },
    breakpoints: { model: 'reader-reflow' },
    media: { rasterImages: true, svgImages: true, halfBlockArt: false },
    actions: { mode: 'links-only', links: true, controls: false },
    darkMode: { model: 'reader-theme', tokens: false },
  }, { nativeProse: true }),
});

// Taken once, so a page (or a trap) that replaces one later cannot pick a surface, a feature, a row or an error.
const getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, define = Object.defineProperty;
const freeze = Object.freeze, apply = Reflect.apply, sliceText = String.prototype.slice;
const SavedRangeError = RangeError, SavedTypeError = TypeError;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

const GROUPS = /** @type {const} */ (['layout', 'breakpoints', 'media', 'actions', 'darkMode', 'stage1', 'stage2']);

/** A frozen own value of a profile part, or undefined: a profile is frozen data, so this reads no prototype.
 * @param {unknown} part @param {string} key @returns {unknown} */
function partValue(part, key) {
  if (part === null || typeof part !== 'object') return undefined;
  const entry = getOwn(part, key);
  return entry !== undefined && hasOwn(entry, 'value') ? entry.value : undefined;
}

/** @typedef {{ feature: string, group: string, name: string, value: unknown }} Flag */

/** Each profile's flags and models in matrix order, listed now while every built-in is the engine's own.
 * @type {Readonly<Record<string, readonly Readonly<Flag>[]>>} */
const FLAGS = freeze(Object.fromEntries(Object.keys(SURFACES).map((id) => [id, freeze(GROUPS.flatMap((group) =>
  Object.entries(SURFACES[/** @type {SurfaceId} */ (id)][group]).map(([name, value]) =>
    freeze({ feature: `${group}.${name}`, group, name, value }))))])));

const UNREADABLE = Symbol('unreadable'), ACCESSOR = Symbol('accessor');

/** One call's reader of a caller's `id`: each object's own descriptor is read once, even when the same object is
 * passed twice. An own enumerable data `id` is the value; an own accessor is ACCESSOR (its getter never runs); a
 * trap that throws, as a revoked proxy's does, is UNREADABLE; anything else, inherited or hidden, is undefined. */
function idReader() {
  /** @type {Map<object, unknown>} */ const seen = new SavedMap();
  /** @param {object} record */
  return (record) => {
    if (apply(mapHas, seen, [record])) return apply(mapGet, seen, [record]);
    /** @type {unknown} */ let id;
    try {
      const entry = getOwn(record, 'id');
      if (entry === undefined) id = undefined;
      else if (!hasOwn(entry, 'value')) id = ACCESSOR;
      else id = entry.enumerable === true ? entry.value : undefined;
    } catch {
      id = UNREADABLE;
    }
    apply(mapSet, seen, [record, id]);
    return id;
  };
}

/** @param {unknown} surface @param {(record: object) => unknown} readId @returns {SurfaceCapabilities} */
function profileOf(surface, readId) {
  const token = typeof surface === 'string' ? surface
    : surface !== null && typeof surface === 'object' ? readId(surface) : undefined;
  if (token === ACCESSOR) throw new SavedTypeError('id must be an own data property');
  const id = token === 'mail' ? 'email' : token;
  if (typeof id !== 'string' || !hasOwn(SURFACES, id)) throw new SavedRangeError('Unsupported surface');
  return SURFACES[/** @type {SurfaceId} */ (id)];
}

/** Look up an exact surface token or a record with an own enumerable data property `id`. `mail` resolves to
 * `email`. An own accessor `id` is a TypeError and never runs; a record a proxy trap makes unreadable has no id.
 * @param {unknown} surface @returns {SurfaceCapabilities} */
export function getSurfaceCapabilities(surface) {
  return profileOf(surface, idReader());
}

/** Test a boolean feature by its exact `group.feature` path. Unknown features return false.
 * @param {unknown} surface @param {unknown} feature @returns {boolean} */
export function supportsSurfaceFeature(surface, feature) {
  const capabilities = getSurfaceCapabilities(surface);
  if (typeof feature !== 'string') return false;
  let dot = -1;
  for (let at = 0; at < feature.length; at++) {
    if (feature[at] !== '.') continue;
    if (dot !== -1) return false;
    dot = at;
  }
  if (dot === -1 || dot === feature.length - 1) return false;
  const group = apply(sliceText, feature, [0, dot]), name = apply(sliceText, feature, [dot + 1]);
  return partValue(partValue(capabilities, group), name) === true;
}

/** @typedef {Readonly<{ feature: string, from: boolean | string, to: boolean | string }>} CapabilityChange */

/** Compare feature flags and models in matrix order, with canonical source and target IDs. A record passed as both
 * is read once. @param {unknown} from @param {unknown} to */
export function compareSurfaceSupport(from, to) {
  const readId = idReader();
  const source = profileOf(from, readId);
  const target = profileOf(to, readId);
  const flags = FLAGS[source.id];
  /** @type {CapabilityChange[]} */ const changes = [];
  for (let at = 0; at < flags.length; at++) {
    const { feature, group, name, value: before } = flags[at];
    const after = partValue(partValue(target, group), name);
    if (before === after) continue;
    const row = { __proto__: null, value: freeze({ feature, from: before, to: after }), writable: true,
      enumerable: true, configurable: true };
    define(changes, changes.length, /** @type {PropertyDescriptor} */ (row));
  }
  return freeze({ from: source.id, to: target.id, changes: freeze(changes) });
}
