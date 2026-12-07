import { getShellProfile, SHELL_PROFILES } from './shell-profile.js';

const MODE_PANELS = Object.freeze(/** @type {const} */ ({
  'single-surface': 'inspector',
  'side-by-side-taste': 'comparison',
  'field-drawer': 'fields',
  'compact-focus': null,
}));
const NARROW_WIDTH = 768;
const MIN_SPLIT_RATIO = 0.2;
const MAX_SPLIT_RATIO = 0.8;

/** @typedef {import('./shell-profile.js').ShellId} ShellId */
/** @typedef {import('./shell-profile.js').PreviewTarget} Surface */
/** @typedef {keyof typeof MODE_PANELS} ShellMode */
/** @typedef {NonNullable<(typeof MODE_PANELS)[ShellMode]>} ShellPanel */
/** @typedef {'surface-tabs' | 'surface' | ShellPanel} FocusZone */
/** @typedef {Readonly<{
 *   profileId: ShellId, mode: ShellMode, activeSurface: Surface, width: number | null,
 *   collapsedPanels: Readonly<Record<ShellPanel, boolean>>, splitRatio: number, focusZone: FocusZone
 * }>} ShellState */
/** @typedef {{
 *   narrow: boolean, surfaceTabs: readonly Surface[], focusZones: FocusZone[],
 *   panel: { id: ShellPanel, expanded: boolean, autoCollapsed: boolean } | null,
 *   split: { primarySurface: Surface, comparisonSurface: Surface, ratio: number } | null
 * }} ShellLayout */
/** @typedef {({ type: 'set-profile', profileId: ShellId } |
 *   { type: 'set-mode', mode: ShellMode } |
 *   { type: 'set-surface', surface: Surface } |
 *   { type: 'set-panel', panel: ShellPanel, collapsed: boolean } |
 *   { type: 'set-width', width: number } |
 *   { type: 'set-split-ratio', ratio: number } |
 *   { type: 'set-focus', zone: FocusZone } |
 *   { type: 'cycle-focus', direction?: 'next' | 'previous' })} ShellAction */

/** @param {unknown} mode @returns {mode is ShellMode} */
function isMode(mode) {
  return typeof mode === 'string' && Object.hasOwn(MODE_PANELS, mode);
}

/** @param {number} width */
function validWidth(width) {
  return Number.isFinite(width) && width >= 0;
}

/** @param {number} ratio */
function clampRatio(ratio) {
  return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, ratio));
}

/**
 * Start with the profile's first surface. A null width means the caller has yet to measure the viewport.
 * @param {ShellId} [profileId]
 * @param {{ mode?: ShellMode, activeSurface?: Surface, width?: number | null, splitRatio?: number }} [options]
 * @returns {ShellState}
 */
export function createShellState(profileId = 'page-builder', options = {}) {
  const profile = getShellProfile(profileId);
  const { mode = 'single-surface', width = null, splitRatio = 0.5 } = options;
  const { activeSurface = profile.previewTargets[0] } = options;
  if (!isMode(mode)) throw new RangeError('Unknown shell mode');
  if (!profile.previewTargets.includes(activeSurface)) throw new RangeError('Surface unavailable in this profile');
  if (width !== null && !validWidth(width)) throw new RangeError('Expected a finite nonnegative viewport width');
  if (!Number.isFinite(splitRatio)) throw new RangeError('Expected a finite split ratio');
  return Object.freeze({
    profileId, mode, activeSurface, width, splitRatio: clampRatio(splitRatio), focusZone: 'surface',
    collapsedPanels: Object.freeze({ inspector: false, comparison: false, fields: false }),
  });
}

/**
 * Inline panels fold below 768 CSS px. The fields drawer can still open as an overlay.
 * A taste split pairs the selected surface with Web, or the first alternate when Web is selected.
 * Its ratio is the share of the split allocated to the selected surface.
 * @param {ShellState} state @returns {ShellLayout}
 */
export function getShellLayout(state) {
  const { capabilities, previewTargets } = getShellProfile(state.profileId);
  const { activeSurface, width } = state;
  const narrow = width !== null && width < NARROW_WIDTH;
  const comparisonSurface = activeSurface === 'web'
    ? previewTargets.find((surface) => surface !== 'web')
    : previewTargets.find((surface) => surface === 'web');
  const id = MODE_PANELS[state.mode];
  const available = {
    inspector: capabilities.inspector,
    comparison: capabilities.inspector && comparisonSurface !== undefined,
    fields: capabilities.fieldBinding,
  };
  const autoCollapsed = narrow && id !== 'fields';
  const panel = id && available[id]
    ? { id, autoCollapsed, expanded: !autoCollapsed && !state.collapsedPanels[id] }
    : null;
  const split = panel?.id === 'comparison' && panel.expanded
    ? { primarySurface: activeSurface, comparisonSurface, ratio: state.splitRatio }
    : null;
  /** @type {FocusZone[]} */
  const focusZones = previewTargets.length > 1 ? ['surface-tabs', 'surface'] : ['surface'];
  if (panel?.expanded) focusZones.push(panel.id);
  return { narrow, panel, split, surfaceTabs: previewTargets, focusZones };
}

/**
 * Apply an action without mutating its input. Invalid or inapplicable actions keep the same state object.
 * Panel preferences and split size survive viewport, mode and profile changes.
 * If a focused zone disappears, focus falls back to the active surface.
 * @param {ShellState} state @param {ShellAction} action @returns {ShellState}
 */
export function reduceShellState(state, action) {
  /** @type {ShellState} */
  let next;
  switch (action?.type) {
    case 'set-mode':
      if (!isMode(action.mode) || action.mode === state.mode) return state;
      next = { ...state, mode: action.mode };
      break;
    case 'set-profile': {
      const { profileId } = action;
      if (profileId === state.profileId || typeof profileId !== 'string'
        || !Object.hasOwn(SHELL_PROFILES, profileId)) return state;
      const { previewTargets } = getShellProfile(profileId);
      const activeSurface = previewTargets.includes(state.activeSurface) ? state.activeSurface : previewTargets[0];
      next = { ...state, profileId, activeSurface };
      break;
    }
    case 'set-surface': {
      const { surface } = action;
      if (surface === state.activeSurface || !getShellProfile(state.profileId).previewTargets.includes(surface)) {
        return state;
      }
      return Object.freeze({ ...state, activeSurface: surface });
    }
    case 'set-panel': {
      const { panel, collapsed } = action;
      const current = getShellLayout(state).panel;
      if (!current || current.id !== panel || typeof collapsed !== 'boolean'
        || state.collapsedPanels[panel] === collapsed) return state;
      next = { ...state, collapsedPanels: Object.freeze({ ...state.collapsedPanels, [panel]: collapsed }) };
      break;
    }
    case 'set-width':
      if (!validWidth(action.width) || action.width === state.width) return state;
      next = { ...state, width: action.width };
      break;
    case 'set-split-ratio': {
      if (!Number.isFinite(action.ratio) || !getShellLayout(state).split) return state;
      const splitRatio = clampRatio(action.ratio);
      return splitRatio === state.splitRatio ? state : Object.freeze({ ...state, splitRatio });
    }
    case 'set-focus': {
      const { zone } = action;
      if (zone === state.focusZone || !getShellLayout(state).focusZones.includes(zone)) return state;
      return Object.freeze({ ...state, focusZone: zone });
    }
    case 'cycle-focus': {
      const { direction = 'next' } = action;
      if (direction !== 'next' && direction !== 'previous') return state;
      const { focusZones } = getShellLayout(state);
      const offset = direction === 'next' ? 1 : -1;
      const index = focusZones.indexOf(state.focusZone);
      const focusZone = focusZones[(index + offset + focusZones.length) % focusZones.length];
      return focusZone === state.focusZone ? state : Object.freeze({ ...state, focusZone });
    }
    default:
      return state;
  }
  const { focusZones } = getShellLayout(next);
  return Object.freeze(focusZones.includes(next.focusZone) ? next : { ...next, focusZone: 'surface' });
}
