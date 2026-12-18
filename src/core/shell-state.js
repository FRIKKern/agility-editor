// The editor shell's state. Options, states and actions are read once per (object, key) per call, own enumerable
// data only; a throwing trap makes an action a no-op, else a TypeError of ours. Built-ins and profiles are taken
// at load and output keys defined, so a replaced built-in or planted setter changes nothing.
import { SHELL_PROFILES } from './shell-profile.js';

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const define = Object.defineProperty, freeze = Object.freeze, keysOf = Object.keys;
const isFinite = Number.isFinite, max = Math.max, min = Math.min;
const MapOf = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const TypeErr = TypeError, RangeErr = RangeError;

const NARROW_WIDTH = 768, MIN_SPLIT_RATIO = 0.2, MAX_SPLIT_RATIO = 0.8;
const PANELS = freeze(['inspector', 'comparison', 'fields']);
const KEYS = freeze(['profileId', 'mode', 'activeSurface', 'width', 'splitRatio', 'focusZone']);
const BROKEN = freeze({ __proto__: null });

/** @typedef {import('./shell-profile.js').ShellId} ShellId */
/** @typedef {import('./shell-profile.js').PreviewTarget} Surface */
/** @typedef {'single-surface' | 'side-by-side-taste' | 'field-drawer' | 'compact-focus'} ShellMode */
/** @typedef {'inspector' | 'comparison' | 'fields'} ShellPanel */
/** @typedef {'surface-tabs' | 'surface' | ShellPanel} FocusZone */
/** @typedef {Readonly<{ profileId: ShellId, mode: ShellMode, activeSurface: Surface, width: number | null,
 *   collapsedPanels: Readonly<Record<ShellPanel, boolean>>, splitRatio: number, focusZone: FocusZone }>} ShellState */
/** @typedef {{ narrow: boolean, surfaceTabs: readonly Surface[], focusZones: FocusZone[],
 *   panel: { id: ShellPanel, expanded: boolean, autoCollapsed: boolean } | null,
 *   split: { primarySurface: Surface, comparisonSurface: Surface, ratio: number } | null }} ShellLayout */
/** @typedef {({ type: 'set-profile', profileId: ShellId } | { type: 'set-mode', mode: ShellMode } |
 *   { type: 'set-surface', surface: Surface } | { type: 'set-panel', panel: ShellPanel, collapsed: boolean } |
 *   { type: 'set-width', width: number } | { type: 'set-split-ratio', ratio: number } |
 *   { type: 'set-focus', zone: FocusZone } | { type: 'cycle-focus', direction?: 'next' | 'previous' })} ShellAction */

/** Each profile's frozen tabs, a copy and its capabilities. @type {Record<string, any>} */
const PROFILES = { __proto__: null };
for (const id of keysOf(SHELL_PROFILES)) {
  const { previewTargets, capabilities } = SHELL_PROFILES[id];
  PROFILES[id] = freeze({ __proto__: null, tabs: previewTargets, list: freeze([...previewTargets]),
    inspector: capabilities.inspector, fieldBinding: capabilities.fieldBinding });
}

/** A mode's panel, null for none, undefined for no mode. */
const panelOf = (mode) => mode === 'single-surface' ? 'inspector' : mode === 'side-by-side-taste' ? 'comparison'
  : mode === 'field-drawer' ? 'fields' : mode === 'compact-focus' ? null : undefined;
const isMode = (mode) => typeof mode === 'string' && panelOf(mode) !== undefined;
const isObject = (v) => v !== null && (typeof v === 'object' || typeof v === 'function');
const validWidth = (width) => isFinite(width) && width >= 0;
const clampRatio = (ratio) => max(MIN_SPLIT_RATIO, min(MAX_SPLIT_RATIO, ratio));

/** @param {readonly unknown[]} list @param {unknown} value */
function indexIn(list, value) {
  for (let at = 0; at < list.length; at += 1) if (list[at] === value) return at;
  return -1;
}

/** @param {unknown} id */
function profileOf(id) {
  const profile = typeof id === 'string' ? PROFILES[id] : undefined;
  if (!profile) throw new RangeErr('Unknown shell profile');
  return profile;
}

/** One call's reader; a throwing or revoked trap throws BROKEN. */
function reader() {
  const seen = new MapOf();
  return (object, key) => {
    let fields = apply(mapGet, seen, [object]);
    if (fields === undefined) apply(mapSet, seen, [object, fields = { __proto__: null }]);
    if (key in fields) return fields[key];
    let found;
    try {
      found = describe(object, key);
    } catch {
      throw BROKEN;
    }
    return (fields[key] = found && found.enumerable === true && hasOwn(found, 'value') ? found.value : undefined);
  };
}

/** `target` with each key, value pair defined. @param {any} target @param {...any} pairs */
function record(target, ...pairs) {
  for (let at = 0; at < pairs.length; at += 2) {
    define(target, pairs[at], /** @type {any} */ ({ __proto__: null, value: pairs[at + 1], writable: true,
      enumerable: true, configurable: true }));
  }
  return target;
}

/** A frozen state, keys in createShellState's order. @param {any} s @returns {any} */
function stateRecord(s) {
  const panels = {}, state = {};
  for (let at = 0; at < PANELS.length; at += 1) record(panels, PANELS[at], s.collapsed[PANELS[at]]);
  for (let at = 0; at < KEYS.length; at += 1) record(state, KEYS[at], s[KEYS[at]]);
  return freeze(record(state, 'collapsedPanels', freeze(panels)));
}

/**
 * Start with the profile's first surface. A null width means the caller has yet to measure the viewport.
 * @param {ShellId} [profileId]
 * @param {{ mode?: ShellMode, activeSurface?: Surface, width?: number | null, splitRatio?: number }} [options]
 * @returns {ShellState}
 */
export function createShellState(profileId = 'page-builder', options = {}) {
  const profile = profileOf(profileId);
  const read = reader();
  const or = (key, fallback) => {
    if (options === null) throw BROKEN;
    const value = isObject(options) ? read(options, key) : undefined;
    return value === undefined ? fallback : value;
  };
  let mode, width, splitRatio, activeSurface;
  try {
    mode = or('mode', 'single-surface'), width = or('width', null), splitRatio = or('splitRatio', 0.5);
    activeSurface = or('activeSurface', profile.list[0]);
  } catch {
    throw new TypeErr('Expected readable shell options');
  }
  if (!isMode(mode)) throw new RangeErr('Unknown shell mode');
  if (indexIn(profile.list, activeSurface) < 0) throw new RangeErr('Surface unavailable in this profile');
  if (width !== null && !validWidth(width)) throw new RangeErr('Expected a finite nonnegative viewport width');
  if (!isFinite(splitRatio)) throw new RangeErr('Expected a finite split ratio');
  return stateRecord({ __proto__: null, profileId, mode, activeSurface, width, splitRatio: clampRatio(splitRatio),
    focusZone: 'surface', collapsed: { __proto__: null, inspector: false, comparison: false, fields: false } });
}

/** @param {any} read @param {unknown} state */
function stateOf(read, state) {
  if (!isObject(state)) throw new TypeErr('Expected a shell state');
  /** @type {any} */ const s = { __proto__: null, collapsed: { __proto__: null } };
  try {
    for (let at = 0; at < KEYS.length; at += 1) s[KEYS[at]] = read(state, KEYS[at]);
    const panels = read(state, 'collapsedPanels');
    if (!isObject(panels) || typeof (s.width ?? 0) !== 'number') throw BROKEN;
    for (let at = 0; at < PANELS.length; at += 1) s.collapsed[PANELS[at]] = read(panels, PANELS[at]);
  } catch {
    throw new TypeErr('Expected a shell state');
  }
  s.profile = profileOf(s.profileId);
  return s;
}

/** @param {any} s @returns {ShellLayout} */
function layoutOf(s) {
  const { profile, activeSurface, width } = s, { list } = profile;
  const narrow = width !== null && width < NARROW_WIDTH;
  let comparisonSurface;
  for (let at = 0; at < list.length && comparisonSurface === undefined; at += 1) {
    if ((list[at] === 'web') !== (activeSurface === 'web')) comparisonSurface = list[at];
  }
  const id = panelOf(s.mode);
  const available = id === 'inspector' ? profile.inspector
    : id === 'comparison' ? profile.inspector && comparisonSurface !== undefined
      : id === 'fields' && profile.fieldBinding;
  const autoCollapsed = narrow && id !== 'fields', expanded = !autoCollapsed && !s.collapsed[id];
  const panel = id && available ? record({}, 'id', id, 'autoCollapsed', autoCollapsed, 'expanded', expanded) : null;
  const split = panel && id === 'comparison' && expanded
    ? record({}, 'primarySurface', activeSurface, 'comparisonSurface', comparisonSurface, 'ratio', s.splitRatio) : null;
  /** @type {FocusZone[]} */
  const focusZones = list.length > 1 ? record([], 0, 'surface-tabs', 1, 'surface') : record([], 0, 'surface');
  if (panel && expanded) record(focusZones, focusZones.length, id);
  return record({}, 'narrow', narrow, 'panel', panel, 'split', split, 'surfaceTabs', profile.tabs, 'focusZones',
    focusZones);
}

/**
 * Inline panels fold below 768 CSS px. The fields drawer can still open as an overlay.
 * A taste split pairs the selected surface with Web, or the first alternate when Web is selected.
 * Its ratio is the share of the split allocated to the selected surface.
 * @param {ShellState} state @returns {ShellLayout}
 */
export function getShellLayout(state) {
  return layoutOf(stateOf(reader(), state));
}

const ACTION_KEYS = freeze({
  __proto__: null, 'set-mode': ['mode'], 'set-profile': ['profileId'], 'set-surface': ['surface'],
  'set-panel': ['panel', 'collapsed'], 'set-width': ['width'], 'set-split-ratio': ['ratio'], 'set-focus': ['zone'],
  'cycle-focus': ['direction'],
});

/**
 * Apply an action without mutating its input. Invalid, inapplicable or unreadable actions keep the same state
 * object. Panel preferences and split size survive viewport, mode and profile changes.
 * If a focused zone disappears, focus falls back to the active surface.
 * @param {ShellState} state @param {ShellAction} action @returns {ShellState}
 */
export function reduceShellState(state, action) {
  const read = reader();
  /** @type {any} */ const a = { __proto__: null };
  try {
    const type = isObject(action) ? read(action, 'type') : undefined;
    const keys = typeof type === 'string' ? ACTION_KEYS[type] : undefined;
    if (!keys) return state;
    a.type = type;
    for (let at = 0; at < keys.length; at += 1) a[keys[at]] = read(action, keys[at]);
  } catch {
    return state;
  }
  const s = stateOf(read, state);
  /** @type {any} */ const next = { __proto__: null, ...s };
  switch (a.type) {
    case 'set-mode':
      if (!isMode(a.mode) || a.mode === s.mode) return state;
      next.mode = a.mode;
      break;
    case 'set-profile': {
      if (a.profileId === s.profileId || typeof a.profileId !== 'string' || !PROFILES[a.profileId]) return state;
      const { list } = next.profile = profileOf(a.profileId);
      next.profileId = a.profileId;
      next.activeSurface = indexIn(list, s.activeSurface) >= 0 ? s.activeSurface : list[0];
      break;
    }
    case 'set-surface':
      if (a.surface === s.activeSurface || indexIn(s.profile.list, a.surface) < 0) return state;
      next.activeSurface = a.surface;
      return stateRecord(next);
    case 'set-panel': {
      const { panel } = layoutOf(s);
      if (!panel || panel.id !== a.panel || typeof a.collapsed !== 'boolean'
        || s.collapsed[a.panel] === a.collapsed) return state;
      next.collapsed = { __proto__: null, ...s.collapsed };
      next.collapsed[a.panel] = a.collapsed;
      break;
    }
    case 'set-width':
      if (!validWidth(a.width) || a.width === s.width) return state;
      next.width = a.width;
      break;
    case 'set-split-ratio':
      if (!isFinite(a.ratio) || !layoutOf(s).split) return state;
      next.splitRatio = clampRatio(a.ratio);
      return next.splitRatio === s.splitRatio ? state : stateRecord(next);
    case 'set-focus':
      if (a.zone === s.focusZone || indexIn(layoutOf(s).focusZones, a.zone) < 0) return state;
      next.focusZone = a.zone;
      return stateRecord(next);
    default: {
      const direction = a.direction === undefined ? 'next' : a.direction;
      if (direction !== 'next' && direction !== 'previous') return state;
      const { focusZones } = layoutOf(s), count = focusZones.length;
      next.focusZone = focusZones[(indexIn(focusZones, s.focusZone) + (direction === 'next' ? 1 : -1) + count) % count];
      return next.focusZone === s.focusZone ? state : stateRecord(next);
    }
  }
  if (indexIn(layoutOf(next).focusZones, next.focusZone) < 0) next.focusZone = 'surface';
  return stateRecord(next);
}
