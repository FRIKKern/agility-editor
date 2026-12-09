// Mounts the viewport bar on a standalone <bp-agility>. A width picks the canvas frame and shows the canvas at that
// many CSS pixels (1:1 with the live page); the guides toggle paints the column overlay; copy stress shows a read-only,
// stressed copy of the section in place of the canvas. The caller loads the BarkUI parts the bar uses.
import { renderCanvas } from '../canvas/grid.js';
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
const FRAME_WIDTHS = new Map([['compact', 375], ['wide', 1280]]);
const EMPTY = /** @type {Parameters<typeof synthesizeCopyStressVariants>[0]} */ (
  /** @type {unknown} */ ({ type: 'section', id: 'viewport', blocks: [] }));
const STRESS_MODES = /** @type {readonly StressMode[]} */ (
  ['off', ...synthesizeCopyStressVariants(EMPTY).map(({ name }) => name)]);
const SHOWN = { display: '', inlineSize: '', boxSizing: '', alignSelf: '' };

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
  /** @type {ViewportState} */
  const state = {
    width: frameForWidth(width) ? /** @type {number} */ (width) : FRAME_WIDTHS.get(editor.frame) ?? 1280,
    showGuides: false,
    stress: 'off',
  };

  const preview = doc.createElement('div');
  preview.dataset.slot = 'agility-canvas';
  preview.dataset.preview = 'copy-stress';
  preview.setAttribute('role', 'region');
  preview.setAttribute('aria-label', 'Copy stress preview');
  preview.inert = true;
  canvas.after(preview);
  const hostOverflow = editor.style.overflowX;
  // A width wider than the window scrolls inside the editor instead of squeezing the canvas.
  editor.style.overflowX = 'auto';

  const { bar, sync } = createViewportBar(doc, {
    onWidthChange: (next) => { setWidth(next); },
    onToggleGuides: (next) => { setGuides(next); },
    onStressChange: (next) => { setStress(next); },
  });
  if (parent) parent.append(bar);
  else editor.before(bar);

  function paint() {
    const stressed = state.stress !== 'off';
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
      editor.frame, { selected: [], lifted: null });
    for (const node of [canvas, preview]) {
      renderCanvasGuides(node, { cols: Number(node.dataset.cols), showGrid: state.showGuides && !node.hidden });
    }
    sync(state);
  }

  // The editor clears the canvas on every render and may change its frame from its own bar: follow both.
  const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer(() => {
    const followed = selectFrame(state.width) === editor.frame ? undefined : FRAME_WIDTHS.get(editor.frame);
    if (followed !== undefined) state.width = followed;
    paint();
    observer.takeRecords();
  });
  observer.observe(canvas, { childList: true });
  observer.observe(editor, { attributes: true, attributeFilter: ['frame'] });

  /** @param {unknown} next one of VIEWPORT_WIDTHS; anything else is refused */
  function setWidth(next) {
    const frame = frameForWidth(next);
    if (!frame) return false;
    state.width = /** @type {number} */ (next);
    if (editor.frame !== frame) editor.frame = frame;
    paint();
    observer.takeRecords();
    return true;
  }

  /** @param {unknown} next */
  function setGuides(next) {
    if (typeof next !== 'boolean') return false;
    state.showGuides = next;
    paint();
    observer.takeRecords();
    return true;
  }

  /** @param {unknown} next 'off' or a copy stress case */
  function setStress(next) {
    if (!isStressMode(next)) return false;
    state.stress = next;
    paint();
    observer.takeRecords();
    return true;
  }

  function destroy() {
    observer.disconnect();
    bar.remove();
    preview.remove();
    renderCanvasGuides(canvas, { cols: 0, showGrid: false });
    canvas.hidden = false;
    Object.assign(canvas.style, SHOWN);
    delete canvas.dataset.viewport;
    editor.style.overflowX = hostOverflow;
  }

  if (frameForWidth(width) && editor.frame !== selectFrame(state.width)) editor.frame = selectFrame(state.width);
  paint();
  observer.takeRecords();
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
