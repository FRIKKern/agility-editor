// A Compact width fits the window. At 320 px, or 1280 px at 400 % zoom, even the narrowest width (375 px) is wider
// than the editor: the canvas was cut off at the right and scrolled sideways inside the editor while the page scrolled
// down (WCAG 1.4.10). A Compact page reflows at any width under 768 px, so the canvas takes the room there is, and the
// width line says so. A Wide width still shows at 1:1 and scrolls, as the author picked it to.
import { selectFrame, SITE_BREAKPOINT } from '../geometry/breakpoints.js';

/** The editor's content box plus the two gutters the canvas bleeds into: the whole room it has. */
const ROOM = 'calc(100% + var(--editor-unit, var(--ui-spacing, 0.25rem))*6)';

// The live container is the page body. A skin can supply that body size on the canvas itself.
// Without a token the canvas's fluid text reflects the previous preset, not the target width.
const textOf = (/** @type {Element | undefined} */ node) => {
  const doc = node?.ownerDocument;
  if (!doc) return 16;
  const style = (/** @type {Element} */ el) => doc.defaultView?.getComputedStyle?.(el);
  const canvas = style(node);
  const token = canvas?.getPropertyValue?.('--agility-type-body')?.trim();
  if (token && /^[\d.]+px$/.test(token)) return parseFloat(token) || 16;
  if (token) return parseFloat(canvas.fontSize) || 16;
  return parseFloat(doc.body && style(doc.body)?.fontSize || '')
    || parseFloat(style(doc.documentElement ?? node)?.fontSize ?? '') || 16;
};

/** The page's column limit in px (geometry/column-limit.js, set on the canvas in rem), 0 without one.
 * @param {Element | undefined} node */
const limitOf = (node) => {
  const rem = Number(/** @type {HTMLElement | undefined} */ (node)?.dataset?.columnLimit ?? 0);
  if (!rem) return 0;
  const root = node?.ownerDocument?.documentElement;
  return rem * (parseFloat(root?.ownerDocument.defaultView?.getComputedStyle?.(root)?.fontSize ?? '') || 16);
};
/** Whether the text alone makes `width` too narrow for Wide. @param {number} width @param {Element} [node] */
const narrowFor = (width, node) => width < SITE_BREAKPOINT.em * textOf(node);

/**
 * The frame a canvas `width` px wide shows. Wide needs 48em in the page's body text: 768 px at 16 px text, 1536 px
 * at 32 px, so large text gets Compact before its words break inside a narrow column. A page whose row of three needs
 * more room gets Compact up to its own limit. /live has the same rules.
 * @param {number} width @param {Element} [node] a canvas in the page
 */
export const frameAt = (width, node) =>
  narrowFor(width, node) || width < limitOf(node) ? 'compact' : 'wide';

/** Which of `widths` to show in `available` px, where nobody has picked one. The layout a reader gets in that room
 * comes first. Between a page's column limit and 1280 px that is Wide, and none of them fits: then the room itself.
 * @template {number} T @param {readonly T[]} widths @param {number} available
 * @param {(width: number) => string} frameOf */
export function widthFor(widths, available, frameOf) {
  const same = widths.filter((width) => frameOf(width) === frameOf(available)), fitting = same.length ? same : widths;
  const fits = fitting.findLast((width) => width <= available);
  return fits ?? (same.length && frameOf(available) === 'wide' ? available : fitting[0]);
}

/** The canvas's widest size at `width`: the room there is for a Compact width, none for a Wide one. */
export const fitCap = (/** @type {number} */ width, /** @type {Element} */ node) =>
  frameAt(width, node) === 'compact' ? ROOM : '';

/**
 * Whether the shown canvas is drawn narrower than its width, the frame a width shows, and a call to `onChange` when a
 * resize changes that, the canvas's text size or the editor's width (then `onChange(true)`): a text size changed
 * while the editor is open, by the browser or a page style, resizes the canvas, so the observer the fit already needs
 * sees it with no probe or listener of its own.
 * @param {HTMLElement} editor @param {HTMLElement[]} nodes the canvas and its preview
 * @param {(resized: boolean) => void} onChange
 */
export function canvasFit(editor, nodes, onChange) {
  let last = false;
  let text = textOf(nodes[0]);
  let room = editor.clientWidth;
  const measure = () => {
    const shown = nodes.find((node) => !node.hidden);
    const drawn = shown?.getBoundingClientRect?.().width ?? 0;
    // Recompute the preview's grid and type from its border box. ROOM and the negative margins
    // keep the editor's own padding so a change in the inner gutters cannot resize that box.
    if (shown && drawn > 0) shown.style.setProperty('--agility-vw', drawn / 100 + 'px');
    return (last = drawn > 0 && drawn < Number(shown?.dataset.viewport) - 0.5);
  };
  const Observer = editor.ownerDocument?.defaultView?.ResizeObserver;
  const observer = Observer ? new Observer((entries) => {
    // Match the reader's min(gap, 100% / columns). Use the actual content box after insets
    // so the computed column-gap is a pixel length for pointer, resize and guide geometry.
    for (const { target, contentRect } of entries) {
      if (target === editor) continue;
      const node = /** @type {HTMLElement} */ (target);
      const cap = `${contentRect.width}px / var(--agility-cols)`;
      node.style.columnGap = `min(var(--agility-gap, var(--agility-gap-m)), ${cap})`;
    }
    const resized = room !== (room = editor.clientWidth);
    if ((last !== measure()) || text !== (text = textOf(nodes[0])) || resized) onChange(resized);
  }) : null;
  for (const node of [editor, ...nodes]) observer?.observe(node);
  /** @param {number} width */
  const frame = (width) => fit.wide && selectFrame(width) === 'wide' ? 'wide' : frameAt(width, nodes[0]);
  const fit = {
    // The author's choice of Wide at a width readers see Wide at 16 px text, even where the canvas's text would pick
    // Compact: the layout most readers see stays editable at large text, at 1:1, scrolling sideways if need be.
    wide: false,
    frame,
    cap: (/** @type {number} */ width) => frame(width) === 'compact' ? ROOM : '',
    /** The choice, offered where the canvas's text makes a Wide width Compact; undefined at the usual text size. */
    get offered() { return narrowFor(SITE_BREAKPOINT.px, nodes[0]) ? fit.wide : undefined; },
    get narrowed() { return measure(); },
    disconnect() { observer?.disconnect(); },
  };
  return fit;
}
