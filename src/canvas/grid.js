import { canvasLabel } from '../model/block-name.js';
import { BLOCK_ROLE, blockSaid } from '../model/block-said.js';
import { displayBlock } from '../model/bound-display.js';
import { appendActionHint, buildAction } from './action.js';
import { buildFigure, figureHtml, REFUSED_SLOT, unshownFrame } from './figure.js';
import { buildForm, formHtml } from './form.js';
import { buildHeading, buildProse, proseHtml } from './prose.js';
import { applyBoundNote, flushText } from './text-edit.js';
import { deepActiveElement } from './canvas-focus.js';
import { emptyPage } from './empty-page.js';
import { effectiveFrame, frameAt, placeOf, resolvePlaces, tokenVar } from './frames.js';
import { copyOf, field, idsOf, isAction, larger, lengthOf, listHas, put, saved } from './grid-read.js';
export { EMPTY_BOX_STYLE } from './empty-page.js';
export { availableFrames, effectiveFrame, frameAt, placeOf, resolvePlaces, tokenVar } from './frames.js';
export { canvasLabel, displayBlock, figureHtml, formHtml, proseHtml, REFUSED_SLOT, unshownFrame };
export { blockLabel } from '../model/block-name.js';
export {
  canFocusCanvas, deepActiveElement, hasCanvasFocus, liveBlock, selectionFocusTarget,
} from './canvas-focus.js';
export const DIVIDER_STYLE = 'color: var(--ui-foreground); border: 0; border-block-start: 1px solid;';

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ frame: string } & ({ id: string } | { ids: string[] })} Lifted */

// The section and the state are copied once per call as own data (grid-read.js): no getter, prototype member or trap
// decides what is drawn, and the built-ins used here are taken at load.
const { apply, valuesOf, isInteger, toText, truthy, setHas, setAdd, weakGet, weakSet } = saved;

/** Inset narrows the content with the large spacing token on both sides. Keep the viewport and grid lines intact.
 * @param {Section | null} section */
export function sectionPadding(section) {
  return field(section, 'variant') === 'inset' ? 'var(--agility-gap-l)' : '';
}

function buildBlockContent(
  /** @type {Document} */ doc,
  /** @type {Block} */ block,
  /** @type {Place | undefined} */ p,
  /** @type {string} */ label,
  /** @type {FieldTitles | undefined} */ fields,
) {
  if (isAction(block)) return buildAction(doc, block, label);
  if (block.type === 'divider') {
    const rule = doc.createElement('hr');
    rule.style.cssText = DIVIDER_STYLE;
    return rule;
  }
  if (block.type === 'heading' || typeof block.heading === 'string') return buildHeading(doc, block, label);
  if (block.type === 'image' || block.type === 'figure') return buildFigure(doc, block, p);
  if (block.type === 'form') return buildForm(doc, block);
  return buildProse(doc, block, label, fields);
}

/** @param {HTMLElement} node @param {string} label @param {Place} place @param {number} cols */
function appendResizeHandles(node, label, place, cols) {
  const area = field(place, 'area');
  const c0 = /** @type {number} */ (field(area, '1')), c1 = /** @type {number} */ (field(area, '3'));
  node.dataset.arrangeable = '';
  const edges = cols === 1 ? ['s'] : ['e', 's', 'se'];
  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e];
    const handle = node.ownerDocument.createElement('span');
    handle.dataset.resize = edge;
    if (edge === 'e') {
      handle.tabIndex = -1;
      handle.setAttribute('role', 'slider');
      handle.setAttribute('aria-label', `${label} width`);
      handle.setAttribute('aria-valuemin', '1');
      handle.setAttribute('aria-valuemax', toText(cols + 1 - c0));
      handle.setAttribute('aria-valuenow', toText(c1 - c0));
    } else handle.setAttribute('aria-hidden', 'true');
    // Presses land on 24px square (WCAG 2.5.8), up and left of the 14px handle: in the block, whose clip-path cuts
    // what is outside it. Inline, as layout.css is at its byte budget.
    const hit = node.ownerDocument.createElement('span');
    hit.style.cssText = 'position:absolute;inset:-13px -3px -3px -13px';
    handle.append(hit);
    node.append(handle);
  }
}

/** Monotonic render generation per canvas, so a render superseded by a nested one never commits stale DOM. */
const renderGen = saved.newWeakMap();
/** @param {HTMLElement} canvas @returns {number | undefined} */
const genOf = (canvas) => apply(weakGet, renderGen, [canvas]);

/** Removes only the snapshotted old children one by one, aborting at once if a nested render ran. */
function clearOld(/** @type {HTMLElement} */ canvas, /** @type {number} */ gen) {
  const live = canvas.childNodes, count = live.length;
  /** @type {ChildNode[]} */ const old = [];
  for (let i = 0; i < count; i++) put(old, i, live[i]);
  for (let i = 0; i < count; i++) {
    if (genOf(canvas) !== gen) return false;
    if (old[i].parentNode === canvas) old[i].remove();
    if (genOf(canvas) !== gen) return false;
  }
  return genOf(canvas) === gen;
}

/**
 * Renders in reading order and stacks unplaced blocks after placed ones (seam 1).
 *
 * Blurs focused descendants and removes old children, stopping if a nested render takes over.
 * @param {HTMLElement} canvas @param {Section | null} rawSection @param {string} frameName
 * @param {{ selected: string[], lifted: Lifted | null, showTypeNames?: boolean, fields?: FieldTitles }} state
 * @returns {boolean} true when this render committed, false when a nested render superseded it
 */
export function renderCanvas(canvas, rawSection, frameName, state) {
  const gen = (genOf(canvas) ?? 0) + 1;
  apply(weakSet, renderGen, [canvas, gen]);
  const blurred = saved.newSet();
  while (true) {
    const focused = deepActiveElement(canvas);
    if (!focused || focused === canvas || !canvas.contains(focused) || apply(setHas, blurred, [focused])) break;
    apply(setAdd, blurred, [focused]);
    const blur = /** @type {{ blur?: unknown }} */ (/** @type {unknown} */ (focused)).blur;
    if (typeof blur === 'function') apply(blur, focused, []);
    if (genOf(canvas) !== gen) return false;
  }
  flushText(canvas);
  if (genOf(canvas) !== gen) return false;
  // Read after the flush, which may commit typed words into the section.
  const copied = copyOf(rawSection), copiedState = copyOf(state);
  const section = /** @type {Section | null} */ (copied !== null && typeof copied === 'object' ? copied : null);
  const lifted = /** @type {Lifted | null} */ (field(copiedState, 'lifted') ?? null);
  const typeNames = field(copiedState, 'showTypeNames'), showTypeNames = typeNames === undefined || truthy(typeNames);
  const fields = /** @type {FieldTitles | undefined} */ (field(copiedState, 'fields'));
  const active = effectiveFrame(section, frameName);
  const frame = frameAt(section, active);
  if (!section || !frame) {
    if (!clearOld(canvas, gen)) return false;
    canvas.style.paddingInline = '';
    delete canvas.dataset.frame;
    delete canvas.dataset.cols;
    if (section) canvas.dataset.section = /** @type {string} */ (field(section, 'id') ?? '');
    else delete canvas.dataset.section;
    return true;
  }
  const cols = /** @type {number} */ (field(frame, 'cols'));
  const places = resolvePlaces(section, active), placed = apply(valuesOf, undefined, [places]);
  let nextRow = 1;
  for (let i = 0; i < placed.length; i++) {
    const area = field(placed[i], 'area');
    if (lengthOf(area) >= 0) nextRow = larger(nextRow, /** @type {number} */ (field(area, '2')));
  }
  const doc = canvas.ownerDocument;
  const sel = idsOf(field(copiedState, 'selected'));
  /** @type {HTMLElement[]} */ const nodes = [];
  const blocks = field(section, 'blocks'), count = lengthOf(blocks);
  for (let b = 0; b < count; b++) {
    const block = /** @type {Block} */ (field(blocks, `${b}`));
    if (block === null || typeof block !== 'object') continue;
    const id = /** @type {string} */ (field(block, 'id'));
    const place = typeof id === 'string' ? placeOf(places, id) : undefined;
    const area = /** @type {number[]} */ (field(place, 'area') ?? [nextRow, 1, nextRow + 1, cols + 1]);
    if (!place) nextRow += 1;
    const node = doc.createElement('div');
    node.dataset.slot = 'agility-block';
    node.dataset.blockId = id;
    node.setAttribute('role', 'group');
    const shown = displayBlock(block, {}, fields), label = canvasLabel(shown);
    // Said "<Type>: <words>, block"; block-said.js says why, and roving.js describes its place and selection.
    node.setAttribute('aria-roledescription', BLOCK_ROLE);
    node.setAttribute('aria-label', blockSaid(shown));
    node.setAttribute('tabindex', '-1');
    applyBoundNote(node, block, fields);
    paintArea(node, area);
    const z = field(place, 'z');
    if (apply(isInteger, undefined, [z])) node.style.zIndex = toText(z);
    applyBlockState(node, sel[id] === true, isLifted(lifted, active, id));
    const contentLabel = showTypeNames ? label : canvasLabel(shown, '');
    node.append(buildBlockContent(doc, shown, place, contentLabel, fields));
    appendActionHint(node, shown);
    if (place) appendResizeHandles(node, label, place, cols);
    put(nodes, nodes.length, node);
  }
  if (!nodes.length) put(nodes, 0, emptyPage(doc));
  if (!clearOld(canvas, gen)) return false;
  canvas.dataset.section = /** @type {string} */ (field(section, 'id') ?? '');
  canvas.style.paddingInline = sectionPadding(section);
  canvas.dataset.frame = active;
  canvas.dataset.cols = toText(cols);
  canvas.style.setProperty('--agility-cols', toText(cols));
  const grid = field(field(section, 'layout'), 'grid');
  canvas.style.setProperty('--agility-row', tokenVar(/** @type {string} */ (field(grid, 'row')), 'row-m'));
  canvas.style.setProperty('--agility-gap', tokenVar(/** @type {string} */ (field(grid, 'gap')), 'gap-m'));
  for (let i = 0; i < nodes.length; i++) canvas.append(nodes[i]);
  return genOf(canvas) === gen;
}

/** Updates selection and lifted ARIA/data attributes on already-rendered blocks in place. */
export function syncSelection(
  /** @type {HTMLElement} */ canvas,
  /** @type {{ selected: string[], lifted: Lifted | null, frameName: string }} */ state,
) {
  const copied = copyOf(state), sel = idsOf(field(copied, 'selected'));
  const lifted = /** @type {Lifted | null} */ (field(copied, 'lifted') ?? null);
  const frameName = /** @type {string} */ (field(copied, 'frameName'));
  const found = canvas.querySelectorAll('[data-slot="agility-block"]');
  for (let i = 0; i < found.length; i++) {
    const node = found[i], id = node.getAttribute('data-block-id') ?? '';
    applyBlockState(node, sel[id] === true, isLifted(lifted, frameName, id));
  }
}

/** @param {Lifted | null} lifted (a copy) @param {string} frame @param {string} id */
function isLifted(lifted, frame, id) {
  if (field(lifted, 'frame') !== frame) return false;
  const ids = field(lifted, 'ids');
  return ids !== undefined ? listHas(ids, id) : field(lifted, 'id') === id;
}

function applyBlockState(
  /** @type {Element} */ node,
  /** @type {boolean} */ isSelected,
  /** @type {boolean} */ grabbed,
) {
  // A group has no selected state, so assistive tech skips aria-selected here; it stays as the state hook that styles
  // and tests read, and roving.js says "selected" in the block's description.
  node.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  node.toggleAttribute('data-selected', isSelected);
  if (grabbed) node.setAttribute('aria-grabbed', 'true');
  else node.removeAttribute('aria-grabbed');
}

/** Paints the four lines of a Seam 1 area, each read once as own data. @param {HTMLElement} node
 * @param {readonly number[]} area */
export function paintArea(node, area) {
  const line = (/** @type {string} */ i) => {
    const at = field(area, i);
    return typeof at === 'number' || typeof at === 'string' ? toText(at) : '';
  };
  const r0 = line('0'), c0 = line('1'), r1 = line('2'), c1 = line('3');
  node.dataset.area = `${r0},${c0},${r1},${c1}`;
  node.style.gridRow = `${r0} / ${r1}`;
  node.style.gridColumn = `${c0} / ${c1}`;
}
