import { copyData, isDataRecord } from '../model/intent.js';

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

/** @param {unknown} name @param {unknown} surface
 * @returns {Readonly<{ name: PresetName, surface: Surface } & Rhythm>}
 */
export function resolveTastePreset(name, surface) {
  if (typeof name !== 'string' || !Object.hasOwn(TASTE_PRESETS, name)) throw new RangeError('unknown taste preset');
  if (surface !== 'web' && surface !== 'email' && surface !== 'tui') throw new RangeError('unknown taste surface');
  const id = /** @type {PresetName} */ (name);
  return Object.freeze({ name: id, surface, ...TASTE_PRESETS[id][surface] });
}

/**
 * Apply a recipe as presentation data alongside a verified Stage 1 JSON artifact. Existing artifact keys,
 * including placement, reading order and field bindings, belong to the same detached snapshot in both stages.
 * Select the returned checkpoint to roll back, or use its IR to try another recipe from Stage 1.
 * @template Artifact @param {Artifact} checkpoint @param {unknown} name @param {unknown} surface
 */
export function applyTastePreset(checkpoint, name, surface) {
  const recipe = resolveTastePreset(name, surface);
  if (!isDataRecord(checkpoint) || !Object.keys(checkpoint).length) {
    throw new TypeError('expected a nonempty Stage 1 artifact');
  }
  const data = copyData(checkpoint, 'checkpoint', (path, message) => {
    throw new TypeError(`${path}: ${message}`);
  });
  if (Object.hasOwn(data, 'stage') && data.stage !== 1) throw new TypeError('expected a Stage 1 artifact');
  const artifactSurface = data.surface === 'mail' ? 'email' : data.surface;
  if (Object.hasOwn(data, 'surface') && artifactSurface !== recipe.surface) {
    throw new TypeError('artifact and recipe must use the same surface');
  }
  const ir = /** @type {Readonly<Artifact>} */ (freezeData(data));
  return Object.freeze({
    checkpoint: Object.freeze({ stage: 1, ir }),
    candidate: Object.freeze({ stage: 2, ir, recipe }),
  });
}
