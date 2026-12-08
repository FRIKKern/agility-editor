import { resolvePlaces } from './grid.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Section} Section */

// Axis order and increasing area lines also give the output sort order.
const EDGES = /** @type {const} */ ([['col', 'left', 1], ['col', 'right', 3], ['row', 'top', 0], ['row', 'bottom', 2]]);

/** @typedef {(typeof EDGES)[number][1]} Edge */
/** @typedef {{ axis: 'col' | 'row', line: number, edge: Edge, matches: string[], relation?: boolean }} Guide */

/** @param {unknown} area @param {number} [lastColumnLine] @returns {area is Area} */
function isArea(area, lastColumnLine = Infinity) {
  if (!Array.isArray(area) || area.length !== 4) return false;
  const [r0, c0, r1, c1] = area;
  return [r0, c0, r1, c1].every((line) => Number.isInteger(line) && line >= 1)
    && r0 < r1 && c0 < c1 && c1 <= lastColumnLine;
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
  const frames = section?.layout?.frames;
  if (!frames || !Object.hasOwn(frames, frame)) return [];
  const cols = frames[frame]?.cols;
  if (!Number.isInteger(cols) || cols < 1 || !isArea(candidateArea, cols + 1)) return [];
  const peers = Object.entries(resolvePlaces(section, frame))
    .filter(([id, place]) => id !== activeId && isArea(place?.area, cols + 1));
  const relations = (section.layout.relations ?? []).filter((relation) =>
    relation?.rel === 'align' && relation.blocks?.includes(activeId));
  /** @type {Guide[]} */
  const guides = [];
  for (const [axis, edge, index] of EDGES) {
    const line = candidateArea[index];
    const matches = peers.filter(([, place]) => place.area[index] === line).map(([id]) => id).sort();
    if (matches.length === 0) continue;
    /** @type {Guide} */
    const guide = { axis, line, edge, matches };
    if (relations.some((relation) => relation.edge === edge && matches.some((id) => relation.blocks.includes(id)))) {
      guide.relation = true;
    }
    guides.push(guide);
  }
  return guides;
}

/**
 * Formats a Seam 1 area as inclusive track numbers, with a single number for a one-track span.
 * @param {unknown} area
 */
export function formatAreaBadge(area) {
  if (!isArea(area)) return '';
  const [r0, c0, r1, c1] = area;
  const range = (start, end) => start + 1 === end ? String(start) : `${start}–${end - 1}`;
  return `Col ${range(c0, c1)} · Row ${range(r0, r1)}`;
}

const GRID = 'agility-grid-guides';
const SNAP = 'agility-snap-guide';
const BADGE = 'agility-area-badge';
const SLOTS = new Set([GRID, SNAP, BADGE]);
const BADGE_Z = 2147483647;

/** @param {string} slot @param {DOMStringMap | Guide} data */
function overlayKey(slot, { axis, line, edge }) {
  return slot === SNAP ? `${slot}:${axis}:${line}:${edge}` : slot;
}

/** @param {HTMLElement} node @param {number} cols */
function paintGrid(node, cols) {
  if (node.dataset.cols === String(cols)) return;
  node.dataset.cols = String(cols);
  Object.assign(node.style, {
    inset: '0', gridColumn: '1 / -1', display: 'grid',
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: 'inherit', opacity: '0.5',
  });
  const tracks = Array.from({ length: cols }, () => {
    const track = node.ownerDocument.createElement('div');
    track.style.borderInline = '1px solid var(--ui-border)';
    return track;
  });
  node.replaceChildren(...tracks);
}

/** @param {HTMLElement} node @param {Guide} guide */
function paintSnap(node, { axis, line, edge, relation }) {
  // Opposite sides of an interior grid line sit on opposite sides of its gap.
  const track = edge === 'right' || edge === 'bottom' ? `${line - 1} / ${line}` : `${line} / ${line + 1}`;
  const vertical = axis === 'col';
  Object.assign(node.style, {
    inset: '0', gridColumn: vertical ? track : '1 / -1', gridRow: vertical ? 'auto' : track,
  });
  node.style.setProperty(`border-${edge}`, `${relation ? 2 : 1}px solid var(--ui-ring-border)`);
  node.toggleAttribute('data-relation', Boolean(relation));
}

/**
 * Synchronizes decorative overlays on the canvas grid. All slots are out of flow and ignore pointer events.
 * @param {HTMLElement} canvas
 * @param {{ cols: number, showGrid?: boolean, guides?: readonly Guide[], activeArea?: Area | null }} state
 */
export function renderCanvasGuides(canvas, { cols, showGrid, guides = [], activeArea }) {
  /** @type {Map<string, HTMLElement>} */
  const stale = new Map();
  for (const child of [...canvas.children]) {
    const node = /** @type {HTMLElement} */ (child);
    const slot = node.dataset?.slot;
    if (!SLOTS.has(slot)) continue;
    const key = overlayKey(slot, node.dataset);
    if (stale.has(key)) node.remove();
    else stale.set(key, node);
  }

  /** @param {string} slot @param {number} level @param {DOMStringMap} [data] */
  function mount(slot, level, data = {}) {
    const key = overlayKey(slot, data);
    const existing = stale.get(key);
    if (existing) {
      stale.delete(key);
      return existing;
    }
    const node = canvas.ownerDocument.createElement('div');
    Object.assign(node.dataset, { slot }, data);
    node.setAttribute('aria-hidden', 'true');
    Object.assign(node.style, { position: 'absolute', pointerEvents: 'none', zIndex: String(level) });
    canvas.append(node);
    return node;
  }

  if (showGrid && Number.isInteger(cols) && cols > 0) paintGrid(mount(GRID, BADGE_Z - 2), cols);
  /** @type {Map<string, Guide>} */
  const uniqueGuides = new Map();
  for (const guide of guides) {
    const key = overlayKey(SNAP, guide);
    if (!uniqueGuides.has(key) || guide.relation) uniqueGuides.set(key, guide);
  }
  for (const guide of uniqueGuides.values()) {
    const { axis, line, edge } = guide;
    paintSnap(mount(SNAP, BADGE_Z - 1, { axis, line: String(line), edge }), guide);
  }
  const label = formatAreaBadge(activeArea);
  if (label) {
    const badge = mount(BADGE, BADGE_Z);
    Object.assign(badge.style, {
      top: 'var(--agility-unit, 0.25rem)', right: 'var(--agility-unit, 0.25rem)',
      padding: '0.25em 0.5em', fontSize: '0.75rem', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
      color: 'var(--ui-foreground)', background: 'var(--ui-background)', border: '1px solid var(--ui-border)',
    });
    if (badge.textContent !== label) badge.textContent = label;
  }
  for (const node of stale.values()) node.remove();
}
