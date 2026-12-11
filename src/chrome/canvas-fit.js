// A Compact width fits the window. At 320 px, or 1280 px at 400 % zoom, even the narrowest width (375 px) is wider
// than the editor: the canvas was cut off at the right and scrolled sideways inside the editor while the page scrolled
// down (WCAG 1.4.10). A Compact page reflows at any width under 768 px, so the canvas takes the room there is, and the
// width line says so. A Wide width still shows at 1:1 and scrolls, as the author picked it to.
import { selectFrame } from '../geometry/breakpoints.js';

/** The editor's content box plus the two gutters the canvas bleeds into: the whole room it has. */
const ROOM = 'calc(100% + var(--agility-unit, var(--ui-spacing, 0.25rem))*6)';

/** The canvas's widest size at `width`: the room there is for a Compact width, none for a Wide one. */
export const fitCap = (/** @type {number} */ width) => selectFrame(width) === 'compact' ? ROOM : '';

/**
 * Whether the shown canvas is drawn narrower than its width, and a call to `onChange` when a resize changes that.
 * @param {HTMLElement} editor @param {HTMLElement[]} nodes the canvas and its preview @param {() => void} onChange
 */
export function canvasFit(editor, nodes, onChange) {
  let last = false;
  const measure = () => {
    const shown = nodes.find((node) => !node.hidden);
    const drawn = shown?.getBoundingClientRect?.().width ?? 0;
    return (last = drawn > 0 && drawn < Number(shown?.dataset.viewport) - 0.5);
  };
  const Observer = editor.ownerDocument?.defaultView?.ResizeObserver;
  const observer = Observer ? new Observer(() => { if (last !== measure()) onChange(); }) : null;
  observer?.observe(editor);
  return {
    get narrowed() { return measure(); },
    disconnect() { observer?.disconnect(); },
  };
}
