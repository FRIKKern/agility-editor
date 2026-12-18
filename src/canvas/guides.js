// Snap guides, the area badge and the overlays that draw them. A section is copied once per call as own data, and
// an area, a guide list and the render state are read as own data (src/model/own-data.js), with built-ins taken at
// load: no getter, setter or prototype member runs or supplies a value, a hostile or revoked proxy is no data, and
// output is written as defined data in indexed loops.
import { frameAt } from '../model/place.js';
import { copyOwn, ownItems, ownList, ownRecord } from '../model/own-data.js';
import { resolvePlaces } from './grid.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Section} Section */

const apply = Reflect.apply, define = Reflect.defineProperty, keysOf = Object.keys, assign = Object.assign;
const create = Object.create, isInteger = Number.isInteger;

// Axis order and increasing area lines also give the output sort order.
const EDGES = /** @type {const} */ ([['col', 'left', 1], ['col', 'right', 3], ['row', 'top', 0], ['row', 'bottom', 2]]);

/** @typedef {(typeof EDGES)[number][1]} Edge */
/** @typedef {{ axis: 'col' | 'row', line: number, edge: Edge, matches: string[], relation?: boolean }} Guide */

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** A fresh copy of a Seam 1 area, four own whole lines from 1 with each start before its end and the last column
 * line at most `last`, else null. @param {unknown} value @param {number} [last] @returns {Area | null} */
function areaOf(value, last = Infinity) {
  const list = ownList(value), items = /** @type {number[]} */ (list.items);
  if (list.length !== 4 || items.length !== 4) return null;
  for (let i = 0; i < 4; i++) if (!apply(isInteger, undefined, [items[i]]) || items[i] < 1) return null;
  if (!(items[0] < items[2] && items[1] < items[3] && items[3] <= last)) return null;
  const area = /** @type {Area} */ (/** @type {unknown} */ ([]));
  for (let i = 0; i < 4; i++) put(area, i, items[i]);
  return area;
}

/** The own items of a list, as a fresh array. @param {unknown} list @returns {unknown[]} */
function valuesOf(list) {
  const items = ownItems(list), out = [];
  for (let i = 0; i < items.length; i++) put(out, i, items[i][1]);
  return out;
}

/** @param {readonly unknown[]} list @param {unknown} value */
function holds(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/**
 * Finds equal named edges in the requested frame's rendered placements. A guide marks a relation when at least
 * one matching peer shares an explicit align relation for that edge with the active block.
 * @param {Section | null | undefined} section
 * @param {string} frame
 * @param {string} activeId
 * @param {unknown} candidateArea A Seam 1 area [rowStart, colStart, rowEnd, colEnd].
 * @returns {Guide[]}
 */
export function computeSnapGuides(section, frame, activeId, candidateArea) {
  if (typeof frame !== 'string') return [];
  /** @type {unknown} */ let own, cols;
  /** @type {Record<string, unknown>} */ let placed;
  try {
    // One read of the section, as own data; the frame and place readers see only that copy, and only when it has
    // its own layout and frames, so Object.prototype never supplies either.
    own = copyOwn(section);
    const frames = ownRecord(ownRecord(own).layout).frames;
    if (frames === null || typeof frames !== 'object') return [];
    cols = ownRecord(frameAt(/** @type {Section} */ (own), frame)).cols;
    placed = ownRecord(resolvePlaces(/** @type {Section} */ (own), frame));
  } catch {
    return [];
  }
  const candidate = apply(isInteger, undefined, [cols]) && cols >= 1 ? areaOf(candidateArea, cols + 1) : null;
  if (!candidate) return [];
  /** @type {[string, Area][]} */ const peers = [];
  const ids = apply(keysOf, undefined, [placed]);
  for (let i = 0; i < ids.length; i++) {
    const area = ids[i] === activeId ? null : areaOf(ownRecord(placed[ids[i]]).area, cols + 1);
    if (area) put(peers, peers.length, [ids[i], area]);
  }
  /** @type {{ edge: unknown, blocks: unknown[] }[]} */ const relations = [];
  const stored = valuesOf(ownRecord(ownRecord(own).layout).relations);
  for (let i = 0; i < stored.length; i++) {
    const relation = ownRecord(stored[i]), blocks = valuesOf(relation.blocks);
    if (relation.rel === 'align' && holds(blocks, activeId)) {
      put(relations, relations.length, { edge: relation.edge, blocks });
    }
  }
  /** @type {Guide[]} */ const guides = [];
  for (let e = 0; e < EDGES.length; e++) {
    const axis = EDGES[e][0], edge = EDGES[e][1], index = EDGES[e][2], line = candidate[index];
    /** @type {string[]} */ const matches = [];
    for (let i = 0; i < peers.length; i++) {
      if (peers[i][1][index] !== line) continue;
      const id = peers[i][0];
      let at = matches.length;
      for (; at > 0 && matches[at - 1] > id; at--) put(matches, at, matches[at - 1]);
      put(matches, at, id);
    }
    if (matches.length === 0) continue;
    /** @type {Guide} */ const guide = /** @type {Guide} */ ({});
    put(guide, 'axis', axis);
    put(guide, 'line', line);
    put(guide, 'edge', edge);
    put(guide, 'matches', matches);
    let related = false;
    for (let r = 0; r < relations.length && !related; r++) {
      if (relations[r].edge !== edge) continue;
      for (let m = 0; m < matches.length && !related; m++) related = holds(relations[r].blocks, matches[m]);
    }
    if (related) put(guide, 'relation', true);
    put(guides, guides.length, guide);
  }
  return guides;
}

/**
 * Formats a Seam 1 area as inclusive track numbers, with a single number for a one-track span.
 * @param {unknown} area
 */
export function formatAreaBadge(area) {
  const own = areaOf(area);
  if (!own) return '';
  const range = (/** @type {number} */ start, /** @type {number} */ end) =>
    start + 1 === end ? `${start}` : `${start}–${end - 1}`;
  return `Col ${range(own[1], own[3])} · Row ${range(own[0], own[2])}`;
}

const GRID = 'agility-grid-guides';
const SNAP = 'agility-snap-guide';
const BADGE = 'agility-area-badge';
const BADGE_Z = 2147483647;

/** @typedef {{ axis: string, line: number, edge: string, relation: boolean }} Snap */

/** @param {unknown} slot @param {{ axis?: unknown, line?: unknown, edge?: unknown }} data */
function overlayKey(slot, data) {
  return slot === SNAP ? `${slot}:${data.axis}:${data.line}:${data.edge}` : `${slot}`;
}

/** A guide to draw, from own data: a known axis and edge on a whole line, else null. @param {unknown} value
 * @returns {Snap | null} */
function snapOf(value) {
  const guide = ownRecord(value), axis = guide.axis, edge = guide.edge, line = guide.line;
  let known = false;
  for (let e = 0; e < EDGES.length; e++) known ||= EDGES[e][0] === axis && EDGES[e][1] === edge;
  if (!known || !apply(isInteger, undefined, [line]) || line < 1) return null;
  return { axis, line, edge, relation: !!guide.relation };
}

/** @param {HTMLElement} node @param {number} cols */
function paintGrid(node, cols) {
  if (node.dataset.cols === `${cols}`) return;
  node.dataset.cols = `${cols}`;
  apply(assign, undefined, [node.style, {
    inset: '0', gridColumn: '1 / -1', display: 'grid',
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: 'inherit', opacity: '0.5',
  }]);
  /** @type {HTMLElement[]} */ const tracks = [];
  for (let i = 0; i < cols; i++) {
    const track = node.ownerDocument.createElement('div');
    track.style.borderInline = '1px solid var(--ui-border)';
    put(tracks, i, track);
  }
  apply(node.replaceChildren, node, tracks);
}

/** @param {HTMLElement} node @param {Snap} guide */
function paintSnap(node, guide) {
  const line = guide.line, edge = guide.edge;
  // Opposite sides of an interior grid line sit on opposite sides of its gap.
  const track = edge === 'right' || edge === 'bottom' ? `${line - 1} / ${line}` : `${line} / ${line + 1}`;
  const vertical = guide.axis === 'col';
  apply(assign, undefined, [node.style, {
    inset: '0', gridColumn: vertical ? track : '1 / -1', gridRow: vertical ? 'auto' : track,
  }]);
  node.style.setProperty(`border-${edge}`, `${guide.relation ? 2 : 1}px solid var(--ui-ring-border)`);
  node.toggleAttribute('data-relation', guide.relation);
}

/**
 * Synchronizes decorative overlays on the canvas grid. All slots are out of flow and ignore pointer events.
 * @param {HTMLElement} canvas
 * @param {{ cols: number, showGrid?: boolean, guides?: readonly Guide[], activeArea?: Area | null }} state
 */
export function renderCanvasGuides(canvas, state) {
  const own = ownRecord(state), cols = own.cols;
  /** @type {Record<string, HTMLElement>} */ const stale = apply(create, undefined, [null]);
  /** @type {HTMLElement[]} */ const children = [];
  const kids = canvas.children;
  for (let i = 0; i < kids.length; i++) put(children, i, kids[i]);
  for (let i = 0; i < children.length; i++) {
    const node = children[i], slot = node.dataset?.slot;
    if (slot !== GRID && slot !== SNAP && slot !== BADGE) continue;
    const key = overlayKey(slot, node.dataset);
    if (stale[key] !== undefined) node.remove();
    else put(stale, key, node);
  }

  /** @param {string} slot @param {number} level @param {Record<string, string>} [data] */
  function mount(slot, level, data = {}) {
    const key = overlayKey(slot, data);
    const existing = stale[key];
    if (existing !== undefined) {
      delete stale[key];
      return existing;
    }
    const node = canvas.ownerDocument.createElement('div');
    apply(assign, undefined, [node.dataset, { slot }, data]);
    node.setAttribute('aria-hidden', 'true');
    apply(assign, undefined, [node.style, { position: 'absolute', pointerEvents: 'none', zIndex: `${level}` }]);
    canvas.append(node);
    return node;
  }

  if (own.showGrid && apply(isInteger, undefined, [cols]) && cols > 0) paintGrid(mount(GRID, BADGE_Z - 2), cols);
  /** @type {Record<string, Snap>} */ const unique = apply(create, undefined, [null]);
  const guides = valuesOf(own.guides);
  for (let i = 0; i < guides.length; i++) {
    const guide = snapOf(guides[i]);
    const key = guide ? overlayKey(SNAP, guide) : '';
    if (guide && (unique[key] === undefined || guide.relation)) put(unique, key, guide);
  }
  const keys = apply(keysOf, undefined, [unique]);
  for (let i = 0; i < keys.length; i++) {
    const guide = unique[keys[i]];
    paintSnap(mount(SNAP, BADGE_Z - 1, { axis: guide.axis, line: `${guide.line}`, edge: guide.edge }), guide);
  }
  const label = formatAreaBadge(own.activeArea);
  if (label) {
    const badge = mount(BADGE, BADGE_Z);
    apply(assign, undefined, [badge.style, {
      top: 'var(--agility-unit, 0.25rem)', right: 'var(--agility-unit, 0.25rem)',
      padding: '0.25em 0.5em', fontSize: '0.75rem', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
      color: 'var(--ui-foreground)', background: 'var(--ui-background)', border: '1px solid var(--ui-border)',
    }]);
    if (badge.textContent !== label) badge.textContent = label;
  }
  const left = apply(keysOf, undefined, [stale]);
  for (let i = 0; i < left.length; i++) stale[left[i]].remove();
}
