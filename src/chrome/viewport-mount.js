// Mounts the viewport bar on a standalone <bp-agility>. A width picks the canvas frame and shows the canvas at that
// many CSS pixels (1:1 with the live page); the guides toggle paints the column overlay; copy stress shows a read-only,
// stressed copy of the section in place of the canvas. The caller loads the BarkUI parts the bar uses.
import { availableFrames, effectiveFrame, hasCanvasFocus, renderCanvas } from '../canvas/grid.js';
import { renderCanvasGuides } from '../canvas/guides.js';
import { synthesizeCopyStressVariants } from '../core/copy-stress.js';
import { selectFrame } from '../geometry/breakpoints.js';
import { createViewportBar } from './viewport-bar.js';

/** @typedef {import('./viewport-bar.js').StressMode} StressMode */
/** @typedef {import('./viewport-bar.js').ViewportState} ViewportState */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {HTMLElement & { frame: string, section: Section | null }} Editor */

/** The bar's widths, in its order. */
export const VIEWPORT_WIDTHS = Object.freeze([375, 430, 768, 1280, 1440]);
export const FRAME_WIDTHS = new Map([['compact', 375], ['wide', 1280]]);
const EMPTY = /** @type {Parameters<typeof synthesizeCopyStressVariants>[0]} */ (
  /** @type {unknown} */ ({ type: 'section', id: 'viewport', blocks: [] }));
const STRESS_MODES = /** @type {readonly StressMode[]} */ (
  ['off', ...synthesizeCopyStressVariants(EMPTY).map(({ name }) => name)]);
/**
 * Capture only the inline properties this mount owns, including their priorities.
 * @param {HTMLElement} node @param {string[]} properties
 */
function saveStyles(node, properties) {
  const { style } = node;
  const saved = properties.map((key) => ({
    key, value: style.getPropertyValue(key), priority: style.getPropertyPriority(key),
  }));
  return () => {
    for (const { key, value, priority } of saved) style.setProperty(key, value, priority);
  };
}

/** @param {unknown} value @returns {value is StressMode} */
const isStressMode = (value) => STRESS_MODES.some((mode) => mode === value);

/**
 * The frame a preview width selects, or null when the width is not one of the bar's.
 * @param {unknown} width
 * @returns {import('../geometry/breakpoints.js').FrameName | null}
 */
export function frameForWidth(width) {
  return VIEWPORT_WIDTHS.some((known) => known === width) ? selectFrame(/** @type {number} */ (width)) : null;
}

/**
 * @param {Editor} editor a connected <bp-agility>
 * @param {{ width?: number, parent?: Element }} [options] the starting width (else the one for the editor's frame)
 *   and where the bar goes (else just before the editor)
 */
export function mountViewport(editor, { width, parent } = {}) {
  const doc = editor.ownerDocument;
  const canvas = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-canvas"]'));
  if (!canvas) throw new Error('Mount the viewport bar after <bp-agility> is connected.');
  const activeFrame = () => effectiveFrame(editor.section, editor.frame);
  /** @type {ViewportState} */
  const state = {
    width: FRAME_WIDTHS.get(activeFrame()) ?? 1280,
    showGuides: false,
    stress: 'off',
  };

  const preview = doc.createElement('div');
  preview.dataset.slot = 'agility-stress';
  preview.setAttribute('role', 'region');
  preview.setAttribute('aria-label', 'Copy stress preview');
  preview.setAttribute('aria-description', 'Read-only');
  const restoreCanvasStyles = saveStyles(canvas, ['display', 'inline-size', 'box-sizing', 'align-self']);
  const restoreHostStyles = saveStyles(editor, ['overflow-x']);
  const canvasHidden = canvas.hidden;
  const canvasViewport = canvas.dataset.viewport;
  canvas.after(preview);
  // A width wider than the window scrolls inside the editor instead of squeezing the canvas.
  editor.style.overflowX = 'auto';

  let destroyed = false;
  const { bar, sync } = createViewportBar(doc, {
    onWidthChange: (next) => { if (!setWidth(next) && !destroyed) sync(state); },
    onToggleGuides: (next) => { setGuides(next); },
    onStressChange: (next) => { setStress(next); },
  });
  if (parent) parent.append(bar);
  else editor.before(bar);

  const stressTrigger = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-slot="select-trigger"]'));

  function paint() {
    const stressed = state.stress !== 'off';
    if (stressed && hasCanvasFocus(canvas)) stressTrigger.focus();
    for (const [node, shown] of /** @type {const} */ ([[canvas, !stressed], [preview, stressed]])) {
      node.hidden = !shown;
      Object.assign(node.style, shown
        ? { display: '', inlineSize: `${state.width}px`, boxSizing: 'border-box', alignSelf: 'safe center' }
        : { display: 'none' });
      node.dataset.viewport = String(state.width);
    }
    const section = stressed ? editor.section : null;
    const variant = section
      ? synthesizeCopyStressVariants(/** @type {typeof EMPTY} */ (/** @type {unknown} */ (section)))
        .find(({ name }) => name === state.stress)
      : undefined;
    preview.dir = variant?.direction ?? '';
    renderCanvas(preview, /** @type {Section | null} */ (/** @type {unknown} */ (variant?.section ?? null)),
      activeFrame(), { selected: [], lifted: null, interactive: false });
    for (const node of [canvas, preview]) {
      renderCanvasGuides(node, { cols: Number(node.dataset.cols), showGrid: state.showGuides && !node.hidden });
    }
    sync(state);
  }

  // The editor clears the canvas on every render and may change its frame from its own bar: follow both.
  const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer(() => {
    const frame = activeFrame();
    const followed = selectFrame(state.width) === frame ? undefined : FRAME_WIDTHS.get(frame);
    if (followed !== undefined) state.width = followed;
    paint();
    observer.takeRecords();
  });
  observer.observe(canvas, { childList: true });
  observer.observe(editor, { attributes: true, attributeFilter: ['frame'] });

  /** @param {unknown} next one of VIEWPORT_WIDTHS; anything else is refused */
  function setWidth(next) {
    const frame = frameForWidth(next);
    if (destroyed || !frame) return false;
    const frames = availableFrames(editor.section);
    if (frames.length && !frames.includes(frame)) return false;
    if (editor.frame !== frame) editor.frame = frame;
    state.width = /** @type {number} */ (next);
    paint();
    observer.takeRecords();
    return true;
  }

  /** @param {unknown} next */
  function setGuides(next) {
    if (destroyed || typeof next !== 'boolean') return false;
    state.showGuides = next;
    paint();
    observer.takeRecords();
    return true;
  }

  /** @param {unknown} next 'off' or a copy stress case */
  function setStress(next) {
    if (destroyed || !isStressMode(next)) return false;
    state.stress = next;
    paint();
    observer.takeRecords();
    return true;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    observer.disconnect();
    bar.remove();
    preview.remove();
    renderCanvasGuides(canvas, { cols: 0, showGrid: false });
    canvas.hidden = canvasHidden;
    restoreCanvasStyles();
    if (canvasViewport === undefined) delete canvas.dataset.viewport;
    else canvas.dataset.viewport = canvasViewport;
    restoreHostStyles();
  }

  if (!setWidth(width)) {
    paint();
    observer.takeRecords();
  }
  return {
    bar,
    preview,
    /** @returns {ViewportState} */
    get state() { return { ...state }; },
    setWidth,
    setGuides,
    setStress,
    destroy,
  };
}
