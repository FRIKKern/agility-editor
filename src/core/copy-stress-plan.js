// What copy stress measures against: the Tier-1 widths per surface, each block's budget at one width (Web from its
// grid frames, Mail from the flowing sheet, Terminal from the original panes), whether a section is complete enough
// to stress, and which surfaces a call asks for. Each reads only own data of copy-stress-read.js's copies and the
// delegates' results, through built-ins taken at load (copy-stress-own.js).
import { selectFrame } from '../geometry/breakpoints.js';
import { computeSurfaceGrid } from '../geometry/surface-grid.js';
import { frameAt, isPinned, validateSection } from '../model/place.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { append, bare, construct, isList, isRecord, keysOf, list, lookup, max, min, num, own, owns, put }
  from './copy-stress-own.js';
import { readable } from './copy-stress-text.js';

/**
 * @typedef {import('../ops/tui-transform.js').WebSection} Section
 * @typedef {keyof typeof WIDTHS} Surface
 * @typedef {{ width: number, height: number | null }} Budget
 * @typedef {{ code: string, path: string, variant?: string, surface?: Surface, width?: number, delta?: number }}
 *   Finding
 */

export const WIDTHS = { web: [360, 768, 1280], mail: [375, 600], tui: [80, 100, 160] };
const SURFACES = /** @type {const} */ (['web', 'mail', 'tui']);
const ROW_HEIGHTS = new Map([['token:row.s', 32], ['token:row.m', 48], ['token:row.l', 64]]);
const GAPS = new Map([['token:gap.s', 8], ['token:gap.m', 16], ['token:gap.l', 24]]);
const SavedTypeError = TypeError, SavedRangeError = RangeError;

/** @param {Section} section @param {Surface} surface @param {number} width @returns {Budget[]} */
export function budgets(section, surface, width) {
  const blocks = /** @type {unknown[]} */ (own(section, 'blocks')), out = list();
  if (surface === 'tui') {
    const nodes = own(transformWebToTui(section, { cols: width }), 'nodes');
    for (let i = 0; i < num(nodes, 'length'); i++) {
      const area = own(own(nodes, i), 'area');
      append(out, { width: num(area, 3) - num(area, 1), height: num(area, 2) - num(area, 0) });
    }
    return out;
  }
  if (surface === 'mail') width = num(own(computeSurfaceGrid({ surface, width }), 'sheet'), 'width');
  const layout = own(section, 'layout');
  if (surface === 'mail' || !layout) {
    for (let i = 0; i < blocks.length; i++) append(out, { width, height: null });
    return out;
  }
  const frames = own(layout, 'frames'), grid = own(layout, 'grid');
  const preferred = selectFrame(width);
  /** @type {unknown} */ let reference;
  const names = isRecord(frames) ? keysOf(frames) : list();
  for (let i = 0; i < names.length && reference === undefined; i++) {
    if (own(own(frames, names[i]), 'ref') === true) reference = own(frames, names[i]);
  }
  const frame = frameAt(section, preferred) ?? reference;
  const pinned = isPinned(/** @type {{ places?: unknown }} */ (frame));
  const places = own(pinned ? frame : reference, 'places');
  const row = lookup(ROW_HEIGHTS, /** @type {string} */ (own(grid, 'row'))) ?? 48;
  const gap = lookup(GAPS, /** @type {string} */ (own(grid, 'gap'))) ?? 16;
  const cols = num(frame, 'cols');
  const track = max(0, (width + gap) / cols - gap);
  for (let i = 0; i < blocks.length; i++) {
    const id = /** @type {string} */ (own(blocks[i], 'id'));
    const area = places && owns(places, id) ? own(own(places, id), 'area') : undefined;
    const rows = area ? num(area, 2) - num(area, 0) : 1;
    const span = pinned && area ? num(area, 3) - num(area, 1) : cols;
    append(out, { width: min(width, span * track + (span - 1) * gap), height: rows * row + (rows - 1) * gap });
  }
  return out;
}

/** @param {unknown} section @returns {Finding[]} */
export function inputFindings(section) {
  const found = own(section, 'blocks'), blocks = isList(found) ? found : list();
  let complete = own(section, 'type') === 'section' && readable(own(section, 'id')) && blocks.length > 0;
  for (let i = 0; complete && i < blocks.length; i++) {
    const block = own(blocks, i);
    complete = readable(own(block, 'id')) && readable(own(block, 'type'));
  }
  if (!complete) return [{ code: 'incomplete-section', path: 'blocks' }];
  const seen = bare();
  for (let i = 0; i < blocks.length; i++) {
    const id = /** @type {string} */ (own(blocks[i], 'id'));
    if (owns(seen, id)) return [{ code: 'duplicate-block', path: 'blocks' }];
    put(seen, id, true);
  }
  if (own(section, 'layout') === undefined) return list();
  const invalid = validateSection(section), out = list();
  for (let i = 0; i < num(invalid, 'length'); i++) append(out, own(invalid, i));
  return out;
}

/** @param {unknown} requested @returns {Surface[]} */
export function surfacesFor(requested) {
  const names = typeof requested === 'string' ? [requested] : requested ?? SURFACES;
  if (!isList(names)) throw construct(SavedTypeError, ['surfaces must be a name or a list of names']);
  /** @type {Surface[]} */ const surfaces = list();
  const seen = bare();
  for (let i = 0; i < names.length; i++) {
    const name = own(names, i) === 'email' ? 'mail' : own(names, i);
    if (typeof name !== 'string' || !owns(WIDTHS, name)) throw construct(SavedRangeError, ['invalid surfaces']);
    if (!owns(seen, name)) append(surfaces, /** @type {Surface} */ (name));
    put(seen, name, true);
  }
  if (!surfaces.length) throw construct(SavedRangeError, ['invalid surfaces']);
  return surfaces;
}
