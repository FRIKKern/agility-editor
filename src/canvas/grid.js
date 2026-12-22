import { canvasLabel } from '../model/block-name.js';
import { BLOCK_ROLE, blockSaid } from '../model/block-said.js';
import { displayBlock } from '../model/bound-display.js';
import { appendActionHint, buildBlockContent, contentSummary } from './block-content.js';
import { figureHtml, REFUSED_SLOT, unshownFrame } from './figure.js';
import { formHtml } from './form.js';
import { canvasType, proseHtml } from './prose.js';
import { applyBoundNote, flushText } from './text-edit.js';
import { deepActiveElement } from './canvas-focus.js';
import { emptyPage } from './empty-page.js';
import {
  articleFlags, canvasRows, effectiveFrame, frameAt, keepTallBox, placeOf, startOnLine, tokenVar,
} from './frames.js';
import {
  colsOf, copyOf, field, idsOf, lengthOf, listHas, put, saved, textOf,
} from './grid-read.js';
export { EMPTY_BOX_STYLE } from './empty-page.js';
export { articleColumn, availableFrames, effectiveFrame, frameAt, placeOf, resolvePlaces, tokenVar } from './frames.js';
export { canvasLabel, displayBlock, figureHtml, formHtml, proseHtml, REFUSED_SLOT, unshownFrame };
export { blockLabel } from '../model/block-name.js';
export {
  canFocusCanvas, deepActiveElement, drawingWaits, hasCanvasFocus, keepRoom, keepTexts, liveBlock, selectionFocusTarget,
} from './canvas-focus.js';
export { DIVIDER_STYLE } from './block-content.js';

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ frame: string } & ({ id: string } | { ids: string[] })} Lifted */

const { apply, isInteger, toText, truthy, setHas, setAdd, weakGet, weakSet } = saved;

/** Inset narrows the content with the large spacing token on both sides. Keep the viewport and grid lines intact.
 * @param {Section | null} section */
export function sectionPadding(section) {
  return field(section, 'variant') === 'inset' ? 'var(--agility-gap-l)' : '';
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
      // The 24px target reaches 7px below the centre. Raise it 10px on narrow blocks so
      // the centre still starts a move. Vertical margin percentages follow the block's width.
      handle.style.cssText = 'top:max(10px,50% - 17px);margin-top:clamp(0px,100% - 54px,10px)';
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
 * Bare grids preserve authored track heights. The editor and its preview fit article rows to their content.
 *
 * Blurs focused descendants and removes old children, stopping if a nested render takes over.
 * @param {HTMLElement} canvas @param {Section | null} rawSection @param {string} frameName
 * @param {{ selected: string[], lifted: Lifted | null, showTypeNames?: boolean,
 *   fitContent?: boolean, fields?: FieldTitles, values?: object }} state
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
  const copied = copyOf(rawSection), copiedState = copyOf(state);
  const section = /** @type {Section | null} */ (copied !== null && typeof copied === 'object' ? copied : null);
  const lifted = /** @type {Lifted | null} */ (field(copiedState, 'lifted') ?? null);
  const typeNames = field(copiedState, 'showTypeNames'), showTypeNames = typeNames === undefined || truthy(typeNames);
  const fields = /** @type {FieldTitles | undefined} */ (field(copiedState, 'fields'));
  const values = /** @type {Record<string, unknown>} */ (field(copiedState, 'values'));
  const active = effectiveFrame(section, frameName);
  const frame = frameAt(section, active), cols = colsOf(frame);
  const fit = field(copiedState, 'fitContent') === true;
  if (!section || !cols) {
    if (!clearOld(canvas, gen)) return false;
    if (fit) canvasType(canvas, false);
    canvas.style.setProperty('--agility-inset', '');
    articleFlags(canvas, null);
    delete canvas.dataset.frame;
    delete canvas.dataset.cols;
    if (section) canvas.dataset.section = textOf(field(section, 'id'));
    else delete canvas.dataset.section;
    return true;
  }
  const { places, rows, article } = canvasRows(section, active, cols);
  const fitted = fit && article;
  const grid = field(field(section, 'layout'), 'grid');
  const row = tokenVar(/** @type {string} */ (field(grid, 'row')), 'row-m');
  const doc = canvas.ownerDocument;
  const sel = idsOf(field(copiedState, 'selected'));
  /** @type {HTMLElement[]} */ const nodes = [];
  const sectionId = textOf(field(section, 'id'));
  const blocks = field(section, 'blocks'), count = lengthOf(blocks);
  for (let b = 0; b < count; b++) {
    const block = /** @type {Block} */ (field(blocks, `${b}`));
    if (block === null || typeof block !== 'object') continue;
    const id = textOf(field(block, 'id'));
    const place = id ? placeOf(places, id) : undefined;
    const area = rows[b].area;
    const node = doc.createElement('div');
    node.dataset.slot = 'agility-block';
    node.dataset.blockId = id;
    node.setAttribute('role', 'group');
    const shown = displayBlock(block, values, fields), label = canvasLabel(shown);
    // Said "<Type>: <words>, block"; block-said.js says why, and roving.js describes its place and selection.
    node.setAttribute('aria-roledescription', BLOCK_ROLE);
    node.setAttribute('aria-label', blockSaid(shown));
    node.setAttribute('tabindex', '-1');
    applyBoundNote(node, block, fields);
    paintArea(node, area);
    if (fitted && cols === 8) keepTallBox(node, area, row);
    const z = field(place, 'z');
    if (apply(isInteger, undefined, [z])) node.style.zIndex = toText(z);
    applyBlockState(node, sel[id] === true, isLifted(lifted, active, id));
    const contentLabel = showTypeNames ? label : canvasLabel(shown, '');
    const content = buildBlockContent(doc, shown, place, contentLabel, fields, [sectionId, id], article);
    // Roving adds the visible summary to the block's position and selection, including when collapsed.
    const summary = contentSummary(shown, content);
    if (summary) {
      const note = node.getAttribute('aria-description');
      node.setAttribute('aria-description', note ? `${summary}. ${note}` : summary);
    }
    if (content) node.append(content);
    if (content && article) startOnLine(node, content);
    appendActionHint(node, shown);
    if (place) appendResizeHandles(node, label, place, cols);
    put(nodes, nodes.length, node);
  }
  if (!nodes.length) put(nodes, 0, emptyPage(doc));
  if (!clearOld(canvas, gen)) return false;
  // Proof renders a bare grid with reader CSS. Only the editor also needs fitted tracks.
  articleFlags(canvas, section, article);
  if (fit) canvasType(canvas, article);
  canvas.dataset.section = sectionId;
  canvas.style.setProperty('--agility-inset', sectionPadding(section));
  canvas.dataset.frame = active;
  canvas.dataset.cols = toText(cols);
  canvas.style.setProperty('--agility-cols', toText(cols));
  canvas.style.setProperty('--agility-row', fitted ? 'calc(' + row + ' / 8)' : row);
  canvas.style.setProperty('row-gap', fitted ? '0px' : '');
  canvas.style.setProperty('--block-pad', fitted ? 'calc(var(--agility-gap) / 2 - 1px)' : '');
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
