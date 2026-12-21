// Mounts the viewport bar on a standalone <bp-agility>. A width picks the canvas frame and shows the canvas at that
// many CSS pixels (1:1 with the live page); the guides toggle paints the column overlay; copy stress shows a read-only,
// stressed copy of the section in place of the canvas. The caller loads the BarkUI parts the bar uses.
import { availableFrames, effectiveFrame, hasCanvasFocus, renderCanvas } from '../canvas/grid.js';
import { CANVAS_WORDS } from '../canvas/prose.js';
import { renderCanvasGuides } from '../canvas/guides.js';
import { synthesizeCopyStressVariants } from '../core/copy-stress.js';
import { canvasFit, frameAt } from './canvas-fit.js';
import { saveStyles } from './save-styles.js';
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
// Keep appearance, words and semantics. Strip whatever
// makes an element reachable (a Tab stop, a link, editable text, drag, media controls, a handler) goes with it, even
// one the canvas only starts drawing later.
const KEPT = new Set(['class', 'style', 'role', 'dir', 'lang', 'id', 'title', 'hidden', 'alt', 'src', 'srcset',
  'sizes', 'width', 'height']);
const DROPPED = new Set(['data-arrangeable', 'aria-selected', 'aria-grabbed', 'aria-keyshortcuts']);
const kept = (/** @type {string} */ name) => !DROPPED.has(name)
  && (KEPT.has(name) || name.startsWith('data-') || name.startsWith('aria-'));
// Controls, frames and players are reachable by what they are, so each is replaced by its words (Chrome lets a video
// take focus even without controls); a details is unwrapped, as without its summary it would draw one to press.
const REPLACED = 'button, input, select, textarea, iframe, embed, object, audio, video';
const UNWRAPPED = 'details, summary';

/**
 * Leave a rendered copy nothing to act on: no Tab stops, links, controls, editable text, embedded frames, players,
 * resize handles, selection or grab cursor.
 * @param {HTMLElement} root
 */
export function stripInteraction(root) {
  for (const handle of root.querySelectorAll('[data-resize]')) handle.remove();
  const doc = root.ownerDocument;
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('*'))) {
    if (node.matches(REPLACED)) {
      const words = doc.createElement('span');
      words.textContent = node.localName === 'input' ? /** @type {HTMLInputElement} */ (node).value : node.textContent;
      node.replaceWith(words);
    } else if (node.matches(UNWRAPPED)) {
      const words = doc.createElement('div');
      while (node.firstChild) words.append(node.firstChild);
      node.replaceWith(words);
    } else {
      for (const name of node.getAttributeNames()) if (!kept(name)) node.removeAttribute(name);
      if (node.hasAttribute('data-block-id')) node.style.cursor = 'auto';
    }
  }
}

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
 * @param {{ width?: number, parent?: Element }} [options] the starting width (else the widest one that fits)
 *   and where the bar goes (else just before the editor)
 */
export function mountViewport(editor, { width, parent } = {}) {
  const doc = editor.ownerDocument;
  const canvas = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-canvas"]'));
  if (!canvas) throw new Error('Mount the viewport bar after <bp-agility> is connected.');
  const activeFrame = () => effectiveFrame(editor.section, editor.frame);
  /** @param {number} available @param {string[]} frames */
  const fittingWidth = (available, frames) => {
    if (!available) return undefined;
    const widths = VIEWPORT_WIDTHS.filter((width) => !frames.length || frames.includes(frameAt(width, canvas)));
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
  const restoreHostStyles = saveStyles(editor, ['overflow-x']);
  const editorBar = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-bar"]'));
  const restoreBarStyles = editorBar ? saveStyles(editorBar,
    ['position', 'inset-inline-start', 'align-items', 'justify-content'])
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

  let destroyed = false;
  const onWidth = (/** @type {number} */ next) => { if (!setWidth(next) && !destroyed) show(); };
  // A Compact width clears the choice of Wide; choosing Wide at one moves to the Wide frame's width.
  const { bar, sync, destroy: releaseBar } = createViewportBar(doc, {
    onWidthChange: (next) => { fit.wide &&= frameForWidth(next) === 'wide'; onWidth(next); },
    onWideChange: (next) => { fit.wide = next; onWidth(frameForWidth(state.width) === 'wide' ? state.width : 1280); },
    onToggleGuides: (next) => { setGuides(next); },
    onStressChange: (next) => { setStress(next); },
  });
  const fit = canvasFit(editor, [canvas, preview], () => onWidth(state.width));
  // The width line says when the canvas is drawn narrower than its width.
  function show() { sync({ ...state, narrowed: fit.narrowed, wide: fit.offered, frame: activeFrame() }); }
  if (parent) parent.append(bar);
  else editor.before(bar);
  // In the editor's own bar its controls join that bar's row, after Undo and Redo, and share their baseline.
  if (parent && parent === editorBar) {
    bar.style.display = 'contents';
    Object.assign(editorBar.style, { alignItems: 'end', justifyContent: 'flex-start' });
  }

  const stressTrigger = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-slot="select-trigger"]'));

  function paint() {
    const stressed = state.stress !== 'off';
    if (stressed && hasCanvasFocus(canvas)) stressTrigger.focus();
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
    show();
  }

  // The editor clears the canvas on every render and may change its frame from its own bar: follow both.
  const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer(() => {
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
  if (!setWidth(width) && !setWidth(fittingWidth(editor.clientWidth, availableFrames(editor.section)))) {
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
