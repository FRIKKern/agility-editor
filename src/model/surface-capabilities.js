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

/** @param {unknown} record @param {string} key @returns {unknown} */
function ownData(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) throw new TypeError(`${key} must be an own data property`);
  return descriptor?.value;
}

/** Look up an exact surface token or a record with an own data property `id`. `mail` resolves to `email`.
 * @param {unknown} surface @returns {SurfaceCapabilities} */
export function getSurfaceCapabilities(surface) {
  const token = typeof surface === 'string' ? surface : ownData(surface, 'id');
  const id = token === 'mail' ? 'email' : token;
  if (typeof id !== 'string' || !Object.hasOwn(SURFACES, id)) throw new RangeError('Unsupported surface');
  return SURFACES[id];
}

/** Test a boolean feature by its exact `group.feature` path. Unknown features return false.
 * @param {unknown} surface @param {unknown} feature @returns {boolean} */
export function supportsSurfaceFeature(surface, feature) {
  const capabilities = getSurfaceCapabilities(surface);
  if (typeof feature !== 'string') return false;
  const [group, name, extra] = feature.split('.', 3);
  return Boolean(name) && extra === undefined && ownData(ownData(capabilities, group), name) === true;
}

const GROUPS = /** @type {const} */ (['layout', 'breakpoints', 'media', 'actions', 'darkMode', 'stage1', 'stage2']);
/** @typedef {Readonly<{ feature: string, from: boolean | string, to: boolean | string }>} CapabilityChange */

/** Compare feature flags and models in matrix order, with canonical source and target IDs.
 * @param {unknown} from @param {unknown} to */
export function compareSurfaceSupport(from, to) {
  const source = getSurfaceCapabilities(from);
  const target = getSurfaceCapabilities(to);
  /** @type {CapabilityChange[]} */ const changes = [];
  for (const group of GROUPS) {
    for (const [name, before] of Object.entries(source[group])) {
      const after = target[group][name];
      if (before !== after) changes.push(Object.freeze({ feature: `${group}.${name}`, from: before, to: after }));
    }
  }
  return Object.freeze({ from: source.id, to: target.id, changes: Object.freeze(changes) });
}
