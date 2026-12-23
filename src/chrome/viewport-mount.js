// Mounts the viewport bar on a standalone <bp-agility>. A width picks the canvas frame and shows the canvas at that
// many CSS pixels (1:1 with the live page); guides paint the column overlay; copy stress shows a read-only, stressed
// copy in place of the canvas. The caller loads the BarkUI parts.
import { whenWritten } from '../canvas/composing.js';
import { availableFrames, effectiveFrame, hasCanvasFocus, renderCanvas } from '../canvas/grid.js';
import { CANVAS_WORDS } from '../canvas/prose.js';
import { renderCanvasGuides } from '../canvas/guides.js';
import { synthesizeCopyStressVariants } from '../core/copy-stress.js';
import { keepBarInView } from './calm-bar.js';
import { canvasFit, frameAt, widthFor } from './canvas-fit.js';
import { saveStyles } from './save-styles.js';
import { stripInteraction } from './strip-interaction.js';
import { createViewportBar } from './viewport-bar.js';

export { stripInteraction };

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
/** @param {unknown} value @returns {value is StressMode} */
const isStressMode = (value) => STRESS_MODES.some((mode) => mode === value);

/**
 * The frame a preview width selects at 16 px text, or null when the width is not one of the bar's.
 * @param {unknown} width
 * @returns {import('../geometry/breakpoints.js').FrameName | null}
 */
export function frameForWidth(width) {
  return VIEWPORT_WIDTHS.some((known) => known === width) ? frameAt(/** @type {number} */ (width)) : null;
}

/**
 * @param {Editor} editor a connected <bp-agility>
 * @param {{ width?: number, parent?: Element, stay?: boolean }} [options] the starting width (else the widest one
 *   that fits), where the bar goes (else just before the editor), and `stay`, whether the editor's bar stays at the
 *   window's top. That is for Agility's own page only: it moves the page's scroll padding, and an app may have a bar
 *   of its own there
 */
export function mountViewport(editor, { width, parent, stay = false } = {}) {
  const doc = editor.ownerDocument;
  const canvas = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-canvas"]'));
  if (!canvas) throw new Error('Mount the viewport bar after <bp-agility> is connected.');
  const activeFrame = () => effectiveFrame(editor.section, editor.frame);
  /** @param {number} available @param {string[]} frames */
  const fittingWidth = (available, frames) => {
    const widths = VIEWPORT_WIDTHS.filter((width) => !frames.length || frames.includes(fit.frame(width)));
    return available ? widthFor(widths, available, fit.frame) : undefined;
  };
  const fitting = () => fittingWidth(editor.clientWidth, availableFrames(editor.section));
  /** @type {ViewportState} */
  const state = {
    width: FRAME_WIDTHS.get(activeFrame()) ?? 1280,
    showGuides: false,
    stress: 'off',
  };

  const preview = doc.createElement('div');
  preview.dataset.slot = 'agility-stress-canvas';
  preview.setAttribute('style', CANVAS_WORDS);
  preview.setAttribute('role', 'region');
  preview.setAttribute('aria-label', 'Preview with test text');
  preview.setAttribute('aria-description', 'Read-only');
  const restoreCanvasStyles = saveStyles(canvas,
    ['display', 'inline-size', 'max-inline-size', 'box-sizing', 'align-self', 'margin-inline',
      '--agility-vw', '--agility-gutter', 'column-gap']);
  const restoreHostStyles = saveStyles(editor, ['overflow-x', 'padding-block-start']);
  const editorBar = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-bar"]'));
  const restoreBarStyles = editorBar ? saveStyles(editorBar,
    ['position', 'inset-inline-start', 'align-items', 'justify-content', 'inset-block-start', 'z-index', 'background',
      'border-bottom', 'margin', 'row-gap', 'padding', 'inline-size', 'box-sizing'])
    : () => {};
  const canvasHidden = canvas.hidden;
  const canvasViewport = canvas.dataset.viewport;
  canvas.after(preview);
  // A Wide frame wider than the window scrolls inside the editor (canvas-fit.js).
  editor.style.overflowX = 'auto';
  // The editor's own bar stays in view, in its gutter: sticky insets count from the padding edge.
  if (editorBar) Object.assign(editorBar.style, { position: 'sticky', insetInlineStart: '0' });
  // The canvas takes the editor's gutter too: only a width wider than the window scrolls.
  const bleed = 'calc(var(--editor-unit, var(--ui-spacing, 0.25rem))*-3)';

  // A width the author or the host picks holds through any resize. Until then a resize re-picks the width a fresh
  // mount in that window would, so Wide and Compact follow it.
  let destroyed = false, pinned = false;
  /** @param {unknown} next */
  const pick = (next) => {
    const taken = setWidth(next);
    if (taken && !pinned) { pinned = true; show(); }
    return taken;
  };
  const onWidth = (/** @type {number} */ next) => { if (!pick(next) && !destroyed) show(); };
  const follow = (/** @type {boolean} */ resized) => {
    const next = resized && !pinned && fitting();
    const to = next || state.width;
    if (fit.frame(to) !== activeFrame() && whenWritten(canvas, () => follow(resized))) return;
    if (!setWidth(to) && !destroyed) show();
  };
  // A Compact width clears the choice of Wide; choosing Wide at one moves to the Wide frame's width.
  const { bar, button: view, sync, destroy: releaseBar } = createViewportBar(doc, {
    onWidthChange: (next) => { fit.wide &&= frameForWidth(next) === 'wide'; onWidth(next); },
    onWideChange: (next) => { fit.wide = next; onWidth(frameForWidth(state.width) === 'wide' ? state.width : 1280); },
    onToggleGuides: (next) => { setGuides(next); },
    onStressChange: (next) => { setStress(next); },
  });
  const fit = canvasFit(editor, [canvas, preview], follow);
  // The width line says when the canvas is drawn narrower. View names a width only if it was picked.
  function show() {
    const frame = activeFrame(), usual = pinned ? fittingWidth(editor.clientWidth, [frame]) : undefined;
    sync({ ...state, narrowed: fit.narrowed, wide: fit.offered, frame, usual: usual ?? state.width });
  }
  const undo = /** @type {HTMLElement | null} */ (
    parent && parent === editorBar ? editorBar.querySelector('[data-slot=toolbar]') : null);
  if (undo) undo.after(bar);
  else if (parent) parent.append(bar);
  else editor.before(bar);
  // In the editor's own bar View comes after Undo and Redo, where it has room to grow.
  if (parent && parent === editorBar) {
    bar.style.display = 'contents';
    Object.assign(editorBar.style, { alignItems: 'center', justifyContent: 'flex-start' });
  }

  const keep = stay && editorBar ? keepBarInView(editor, editorBar) : undefined;
  function paint() {
    const stressed = state.stress !== 'off';
    if (stressed && hasCanvasFocus(canvas)) view.focus();
    for (const [node, shown] of /** @type {const} */ ([[canvas, !stressed], [preview, stressed]])) {
      node.hidden = !shown;
      Object.assign(node.style, shown
        ? { display: '', inlineSize: `${state.width}px`, maxInlineSize: fit.cap(state.width),
          boxSizing: 'border-box', alignSelf: 'safe center', marginInline: bleed }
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
      activeFrame(), { selected: [], lifted: null, fitContent: true });
    stripInteraction(preview);
    for (const node of [canvas, preview]) {
      // Match the live gutter (less the border) only for a populated grid. Empty help spans the canvas.
      const populated = node.querySelector('[data-slot="agility-block"]');
      node.style.setProperty('--agility-gutter', populated ? 'calc(var(--pad) - 1px)' : '');
      renderCanvasGuides(node, { cols: Number(node.dataset.cols), showGrid: state.showGuides && !node.hidden });
    }
    // Only a canvas wider than the editor scrolls in it. A box that scrolls would hold the bar in its own top.
    if (stay) editor.style.overflowX = !fit.cap(state.width) && state.width > editor.clientWidth ? 'auto' : 'clip';
    keep?.fit();
    show();
  }

  // The editor clears the canvas on every render and may change its frame from its own bar: both count.
  const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer((records) => {
    pinned ||= records.some(({ attributeName }) => attributeName === 'frame');
    const frame = activeFrame(), usual = pinned ? undefined : fitting();
    if (usual) {
      // The page can have got or lost a column limit: as a fresh load shows it, once open text is written.
      const off = usual !== state.width || fit.frame(usual) !== frame;
      if (off && !whenWritten(canvas, () => follow(true)) && setWidth(usual)) return;
    } else if (fit.frame(state.width) !== frame) {
      // Screen size is explicit, even when large text would make every preview width Compact.
      fit.wide = frame === 'wide' && fit.offered !== undefined;
      state.width = fittingWidth(editor.clientWidth, [frame]) ?? FRAME_WIDTHS.get(frame) ?? state.width;
    }
    paint();
    observer.takeRecords();
  });
  observer.observe(canvas, { childList: true });
  observer.observe(editor, { attributes: true, attributeFilter: ['frame'] });

  /** @param {unknown} next one of VIEWPORT_WIDTHS, or what fits when nobody has picked; anything else is refused */
  function setWidth(next) {
    const frame = (frameForWidth(next) || (next && !pinned && next === fitting()))
      && fit.frame(/** @type {number} */ (next));
    if (destroyed || !frame) return false;
    const frames = availableFrames(editor.section);
    if (frames.length && !frames.includes(frame)) return false;
    // Set even when it matches: an element left without a `frame` would follow its own width, not the bar's.
    if (editor.getAttribute('frame') !== frame) editor.frame = frame;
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
    fit.disconnect();
    releaseBar();
    keep?.destroy();
    bar.remove();
    preview.remove();
    renderCanvasGuides(canvas, { cols: 0, showGrid: false });
    canvas.hidden = canvasHidden;
    restoreCanvasStyles();
    if (canvasViewport === undefined) delete canvas.dataset.viewport;
    else canvas.dataset.viewport = canvasViewport;
    restoreHostStyles();
    restoreBarStyles();
  }

  // The canvas bleeds into both gutters: its whole client width is available.
  if (!pick(width) && !setWidth(fitting())) {
    paint();
    observer.takeRecords();
  }
  return {
    bar,
    preview,
    /** @returns {ViewportState} */
    get state() { return { ...state }; },
    setWidth: pick,
    setGuides,
    setStress,
    destroy,
  };
}
