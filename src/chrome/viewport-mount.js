// Mounts the viewport bar on a standalone <bp-agility>. A width picks the canvas frame and shows the canvas at that
// many CSS pixels (1:1 with the live page); the guides toggle paints the column overlay; copy stress shows a read-only,
// stressed copy of the section in place of the canvas. The caller loads the BarkUI parts the bar uses.
import {
  availableFrames, deepActiveElement, effectiveFrame, hasCanvasFocus, renderCanvas,
} from '../canvas/grid.js';
import { applyOpen, whenClosed } from '../canvas/open-box.js';
import { CANVAS_WORDS } from '../canvas/prose.js';
import { renderCanvasGuides } from '../canvas/guides.js';
import { synthesizeCopyStressVariants } from '../core/copy-stress.js';
import { keepBarInView } from './calm-bar.js';
import { canvasFit } from './canvas-fit.js';
import { saveStyles } from './save-styles.js';
import { stripInteraction } from './strip-interaction.js';
import { createViewportBar } from './viewport-bar.js';
import { isStressMode } from './viewport-stress.js';
import { FRAME_WIDTHS, frameForWidth, VIEWPORT_WIDTHS } from './viewport-widths.js';

export { FRAME_WIDTHS, frameForWidth, stripInteraction, VIEWPORT_WIDTHS };

/** @typedef {Parameters<typeof synthesizeCopyStressVariants>[0]} StressSection */
/** @typedef {import('./viewport-bar.js').ViewportState} ViewportState */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {HTMLElement & { frame: string, section: Section | null }} Editor */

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
    if (!available) return undefined;
    const widths = VIEWPORT_WIDTHS.filter((width) => !frames.length || frames.includes(fit.frame(width)));
    return widths.findLast((width) => width <= available) ?? widths[0];
  };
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
  // A Wide frame wider than the window scrolls inside the editor; a Compact one fits it (canvas-fit.js).
  editor.style.overflowX = 'auto';
  // The editor's own bar stays in view, in its gutter, while the canvas scrolls: sticky insets count from the
  // padding edge.
  if (editorBar) Object.assign(editorBar.style, { position: 'sticky', insetInlineStart: '0' });
  // The canvas takes the editor's gutter too: a width as wide as the window fits it at 1:1 without scrolling, and only
  // a wider one scrolls.
  const bleed = 'calc(var(--editor-unit, var(--ui-spacing, 0.25rem))*-3)';

  // A width the author picks (here, in the editor's own bar, or by the host) holds through any resize. Until then a
  // resize re-picks the width a fresh mount in that window would, so Wide and Compact follow the window: at once, or
  // when the author closes the text or form that is open.
  let destroyed = false, pinned = false;
  /** @param {unknown} next */
  const pick = (next) => setWidth(next) && (pinned = true);
  const onWidth = (/** @type {number} */ next) => { if (!pick(next) && !destroyed) show(); };
  const follow = (/** @type {boolean} */ resized) => {
    const next = resized && !pinned && fittingWidth(editor.clientWidth, availableFrames(editor.section));
    if (!setWidth(next || state.width) && !destroyed) show();
  };
  const resize = () => follow(true), refit = () => follow(false);
  /** What the author picks here. When an open form can't be closed, it stays, and so does the view. @template T
   * @param {(next: T) => void} pick */
  const asked = (pick) => (/** @type {T} */ next) => { if (applyOpen(editor)) pick(next); else show(); };
  // A Compact width clears the choice of Wide; choosing Wide at one moves to the Wide frame's width.
  const { bar, button: view, sync, destroy: releaseBar } = createViewportBar(doc, {
    onWidthChange: asked((next) => { fit.wide &&= frameForWidth(next) === 'wide'; onWidth(next); }),
    onWideChange: asked((next) => {
      fit.wide = next;
      onWidth(frameForWidth(state.width) === 'wide' ? state.width : 1280);
    }),
    onToggleGuides: (next) => { setGuides(next); },
    onStressChange: asked((next) => { setStress(next); }),
  });
  const fit = canvasFit(editor, [canvas, preview], (resized) => {
    if (whenClosed(editor, resized ? resize : refit) || !resized) return;
    // The canvas keeps its width meanwhile. In a window that got narrow, the open box comes into it.
    const box = deepActiveElement(canvas);
    if (box && canvas.contains(box)) box.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
  // The width line says when the canvas is drawn narrower than its width.
  function show() {
    const frame = activeFrame(), usual = fittingWidth(editor.clientWidth, [frame]) ?? state.width;
    sync({ ...state, narrowed: fit.narrowed, wide: fit.offered, frame, usual });
  }
  const undo = /** @type {HTMLElement | null} */ (
    parent && parent === editorBar ? editorBar.querySelector('[data-slot=toolbar]') : null);
  if (undo) undo.before(bar);
  else if (parent) parent.append(bar);
  else editor.before(bar);
  // In the editor's own bar View joins that bar's row, after Wide and Compact and before Undo and Redo.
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
      ? synthesizeCopyStressVariants(/** @type {StressSection} */ (/** @type {unknown} */ (section)))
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
    // Only a canvas wider than the editor scrolls sideways in it. A box that scrolls would hold the bar in its own top.
    if (stay) editor.style.overflowX = !fit.cap(state.width) && state.width > editor.clientWidth ? 'auto' : 'clip';
    keep?.fit();
    show();
  }

  // The editor clears the canvas on every render and may change its frame from its own bar: follow both.
  const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer((records) => {
    pinned ||= records.some(({ attributeName }) => attributeName === 'frame');
    const frame = activeFrame();
    if (fit.frame(state.width) !== frame) {
      // Screen size is explicit, even when large text would make every preview width Compact.
      fit.wide = frame === 'wide' && fit.offered !== undefined;
      state.width = fittingWidth(editor.clientWidth, [frame]) ?? FRAME_WIDTHS.get(frame) ?? state.width;
    }
    paint();
    observer.takeRecords();
  });
  observer.observe(canvas, { childList: true });
  observer.observe(editor, { attributes: true, attributeFilter: ['frame'] });

  /** @param {unknown} next one of VIEWPORT_WIDTHS; anything else is refused */
  function setWidth(next) {
    const frame = frameForWidth(next) && fit.frame(/** @type {number} */ (next));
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

  // The canvas bleeds into both gutters, so the whole editor's client width is available.
  if (!pick(width) && !setWidth(fittingWidth(editor.clientWidth, availableFrames(editor.section)))) {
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
