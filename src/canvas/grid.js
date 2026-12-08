// Canvas grid renderer: draws a section's blocks in reading order positioned by the active frame's places, using
// CSS grid tokens only (seam 1). Pure DOM construction; no HTML strings, no colour literals.

import { isPinned } from '../model/place.js';
import { suggestCompact } from '../geometry/derive.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

const TOKEN_RE = /^token:([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)$/;

/** Converts a seam 1 grid token name such as "token:row.m" to a CSS custom-property reference. */
export function tokenVar(/** @type {string | undefined} */ token, /** @type {string} */ fallback) {
  const m = typeof token === 'string' ? token.match(TOKEN_RE) : null;
  const key = m ? m[1].replace(/\./g, '-') : fallback;
  return `var(--bark-grid-${key}, var(--agility-${key}))`;
}

/** Frame names present on `section`. */
export function availableFrames(/** @type {Section | null} */ section) {
  return Object.keys(section?.layout?.frames ?? {});
}

/**
 * The effective frame name on `section`: `frameName` when present, else the `ref` frame, else the first frame.
 * Rendering, chrome and placement ops all use this so a missing frame never splits view from edits.
 * @param {Section | null} section @param {string} frameName @returns {string}
 */
export function effectiveFrame(section, frameName) {
  const frames = section?.layout?.frames;
  if (!frames) return frameName;
  if (Object.hasOwn(frames, frameName)) return frameName;
  const ref = Object.keys(frames).find((k) => frames[k]?.ref === true);
  return ref ?? Object.keys(frames)[0] ?? frameName;
}

/**
 * The places to draw for `frameName`: the effective frame's own pinned places, or derived boxes from the reference
 * frame (seam 1 rule 3).
 * @param {Section | null} section @param {string} frameName @returns {Record<string, Place>}
 */
export function resolvePlaces(section, frameName) {
  const frames = section?.layout?.frames;
  if (!frames) return {};
  const active = effectiveFrame(section, frameName);
  const frame = frames[active];
  if (!frame) return {};
  if (isPinned(frame)) return frame.places ?? {};
  const ref = Object.values(frames).find((f) => f?.ref === true);
  return ref ? suggestCompact(section, ref, frame.cols) : {};
}

/** Accessible name of a block on the canvas. */
export function blockLabel(/** @type {Block} */ block) {
  for (const key of ['label', 'title', 'name', 'heading', 'text']) {
    const val = block[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return block.id;
}

/** Builds DOM content for one block without HTML strings. */
function buildBlockContent(
  /** @type {Document} */ doc,
  /** @type {Block} */ block,
  /** @type {Place | undefined} */ p,
) {
  if (block.type === 'action') {
    const a = doc.createElement('a'), { href } = block;
    a.dataset.slot = 'agility-action';
    a.href = typeof href === 'string' && !/[\s\\\p{Cc}]/u.test(href)
      && (/^(#|\/(?!\/))/.test(href) || /^https?:\/\/[^/]/i.test(href) && URL.canParse(href)) ? href : '#';
    a.textContent = typeof block.text === 'string' ? block.text : blockLabel(block);
    a.tabIndex = -1;
    a.draggable = false;
    for (const event of ['click', 'auxclick']) a.addEventListener(event, (e) => e.preventDefault());
    return a;
  }
  if (block.type === 'heading' || typeof block.heading === 'string') {
    const raw = typeof block.level === 'number' ? block.level : 2;
    const level = Math.min(6, Math.max(1, Math.round(raw)));
    const h = doc.createElement(`h${level}`);
    h.textContent = String(block.heading ?? block.text ?? blockLabel(block));
    return h;
  }
  if (block.type === 'image' || block.type === 'figure') {
    const fig = doc.createElement('figure');
    if (typeof block.src === 'string' && block.src) {
      const img = doc.createElement('img');
      img.src = block.src;
      img.alt = typeof block.alt === 'string' ? block.alt : '';
      if (Array.isArray(p?.focal) && p.focal.length === 2) {
        img.style.objectPosition = `${Math.round(p.focal[0] * 100)}% ${Math.round(p.focal[1] * 100)}%`;
      }
      fig.append(img);
    }
    const cap = doc.createElement('figcaption');
    cap.textContent = String(block.caption ?? block.text ?? blockLabel(block));
    fig.append(cap);
    return fig;
  }
  const body = doc.createElement('p');
  const text = typeof block.text === 'string' ? block.text
    : typeof block.content === 'string' ? block.content : blockLabel(block);
  body.textContent = text;
  return body;
}

/** @param {HTMLElement} node @param {string} label @param {Place} place @param {number} cols */
function appendResizeHandles(node, label, { area: [, c0, , c1] }, cols) {
  node.dataset.arrangeable = '';
  const shortcuts = 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown';
  node.setAttribute('aria-keyshortcuts', cols > 1 ? `F2 ${shortcuts}` : shortcuts);
  for (const edge of cols === 1 ? ['s'] : ['e', 's', 'se']) {
    const handle = node.ownerDocument.createElement('span');
    handle.dataset.resize = edge;
    if (edge === 'e') {
      handle.tabIndex = -1;
      handle.setAttribute('role', 'slider');
      handle.setAttribute('aria-label', `${label} width`);
      handle.setAttribute('aria-valuemin', '1');
      handle.setAttribute('aria-valuemax', String(cols + 1 - c0));
      handle.setAttribute('aria-valuenow', String(c1 - c0));
    } else handle.setAttribute('aria-hidden', 'true');
    node.append(handle);
  }
}

/** Monotonic render generation per canvas, so a render superseded by a nested one never commits stale DOM. */
const renderGen = new WeakMap();

/** Deepest activeElement in `node`'s root (walking open ShadowRoots), or null. */
export function deepActiveElement(/** @type {Node} */ node) {
  const root = /** @type {any} */ (node.getRootNode?.() ?? node.ownerDocument);
  let cur = root?.activeElement ?? node.ownerDocument?.activeElement ?? null;
  while (cur?.shadowRoot?.activeElement) cur = cur.shadowRoot.activeElement;
  return cur && cur.nodeType === 1 ? /** @type {Element} */ (cur) : null;
}

export function hasCanvasFocus(/** @type {HTMLElement | null} */ canvas) {
  return Boolean(canvas?.isConnected && canvas.contains(deepActiveElement(canvas)));
}

export function canFocusCanvas(/** @type {HTMLElement | null} */ canvas) {
  if (!canvas?.isConnected) return false;
  const cur = deepActiveElement(canvas), doc = canvas.ownerDocument;
  return !cur || cur === doc.body || cur === doc.documentElement || canvas.contains(cur);
}

/** @param {HTMLElement | null} canvas @param {EventTarget | null} target */
export function liveBlock(canvas, target) {
  const block = /** @type {HTMLElement | null} */ (/** @type {Element | null} */ (target)
    ?.closest?.('[data-slot="agility-block"]'));
  return block?.isConnected && canvas?.contains(block) ? block : null;
}

/** @param {HTMLElement} canvas @param {string} id @param {Element | null} previous */
export function selectionFocusTarget(canvas, id, previous) {
  const block = canvas.querySelector(`[data-block-id="${CSS.escape(id)}"]`);
  const width = previous?.matches('[data-resize="e"]') && previous.parentElement?.getAttribute('data-block-id') === id;
  return /** @type {HTMLElement | null} */ (width ? block?.querySelector('[data-resize="e"]') ?? block : block);
}

/** Removes only the snapshotted old children one by one, aborting immediately if a nested render ran. */
function clearOld(/** @type {HTMLElement} */ canvas, /** @type {number} */ gen) {
  for (const child of [...canvas.childNodes]) {
    if (renderGen.get(canvas) !== gen) return false;
    if (child.parentNode === canvas) child.remove();
    if (renderGen.get(canvas) !== gen) return false;
  }
  return renderGen.get(canvas) === gen;
}

/**
 * Renders `section` into `canvas` for the effective frame of `frameName`, keeping DOM order equal to block reading
 * order (seam 1 rule 8) and stacking unplaced blocks after placed ones (seam 1 rule 4).
 *
 * Releases focus from any focused descendant (walking ShadowRoots, bounded by node identity so acyclic chains of
 * any length finish and cyclic chains terminate) and removes old children incrementally, aborting immediately if a
 * nested render supersedes `gen` so stale DOM never overwrites a newer paint.
 * @param {HTMLElement} canvas @param {Section | null} section @param {string} frameName
 * @param {{ selected: string[], lifted: { frame: string, id: string } | null }} state
 * @returns {boolean} true when this render committed, false when a nested render superseded it
 */
export function renderCanvas(canvas, section, frameName, { selected, lifted }) {
  const gen = (renderGen.get(canvas) ?? 0) + 1;
  renderGen.set(canvas, gen);
  const blurred = new Set();
  while (true) {
    const focused = deepActiveElement(canvas);
    if (!focused || focused === canvas || !canvas.contains(focused) || blurred.has(focused)) break;
    blurred.add(focused);
    if (typeof /** @type {any} */ (focused).blur === 'function') /** @type {HTMLElement} */ (focused).blur();
    if (renderGen.get(canvas) !== gen) return false;
  }
  if (renderGen.get(canvas) !== gen) return false;
  if (!section) {
    if (!clearOld(canvas, gen)) return false;
    delete canvas.dataset.frame;
    delete canvas.dataset.cols;
    delete canvas.dataset.section;
    return true;
  }
  const active = effectiveFrame(section, frameName);
  const frame = section.layout?.frames?.[active];
  canvas.dataset.section = section.id ?? '';
  if (!frame) return clearOld(canvas, gen);
  const cols = frame.cols;
  const places = resolvePlaces(section, active);
  let nextRow = 1;
  for (const p of Object.values(places)) if (Array.isArray(p?.area)) nextRow = Math.max(nextRow, p.area[2]);
  const doc = canvas.ownerDocument;
  const sel = new Set(selected);
  const nodes = [];
  for (const block of section.blocks ?? []) {
    const place = places[block.id];
    const area = place?.area ?? [nextRow, 1, nextRow + 1, cols + 1];
    if (!place) nextRow += 1;
    const node = doc.createElement('div');
    node.dataset.slot = 'agility-block';
    node.dataset.blockId = block.id;
    node.dataset.area = area.join(',');
    node.setAttribute('role', 'group');
    const label = blockLabel(block);
    node.setAttribute('aria-label', label);
    node.setAttribute('tabindex', '0');
    node.style.gridRow = `${area[0]} / ${area[2]}`;
    node.style.gridColumn = `${area[1]} / ${area[3]}`;
    if (Number.isInteger(place?.z)) node.style.zIndex = String(place.z);
    applyBlockState(node, sel.has(block.id), !!lifted && lifted.frame === active && lifted.id === block.id);
    node.append(buildBlockContent(doc, block, place));
    if (place) appendResizeHandles(node, label, place, cols);
    nodes.push(node);
  }
  if (!clearOld(canvas, gen)) return false;
  canvas.dataset.frame = active;
  canvas.dataset.cols = String(cols);
  canvas.style.setProperty('--agility-cols', String(cols));
  canvas.style.setProperty('--agility-row', tokenVar(section.layout?.grid?.row, 'row-m'));
  canvas.style.setProperty('--agility-gap', tokenVar(section.layout?.grid?.gap, 'gap-m'));
  canvas.append(...nodes);
  return renderGen.get(canvas) === gen;
}

/** Updates selection and lifted ARIA/data attributes on already-rendered blocks in place. */
export function syncSelection(
  /** @type {HTMLElement} */ canvas,
  /** @type {{ selected: string[], lifted: { frame: string, id: string } | null, frameName: string }} */ state,
) {
  const sel = new Set(state.selected);
  for (const node of canvas.querySelectorAll('[data-slot="agility-block"]')) {
    const id = node.getAttribute('data-block-id') ?? '';
    const isLifted = !!state.lifted && state.lifted.frame === state.frameName && state.lifted.id === id;
    applyBlockState(node, sel.has(id), isLifted);
  }
}

function applyBlockState(
  /** @type {Element} */ node,
  /** @type {boolean} */ isSelected,
  /** @type {boolean} */ grabbed,
) {
  node.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  node.toggleAttribute('data-selected', isSelected);
  if (grabbed) node.setAttribute('aria-grabbed', 'true');
  else node.removeAttribute('aria-grabbed');
}
