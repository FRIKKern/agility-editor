// The mark round what is chosen. Each chosen block has its own line, in layout.css. Here is what lies over all blocks,
// however high one of them stands: one calm frame round blocks chosen together, when everything inside it is chosen,
// and the thicker line round the block the keyboard is on. With another block inside, the frame would say that it is
// chosen too, so then each block keeps its own line. These are cells of the canvas's own grid, so they follow the
// blocks without being measured, and presses go through them.
import { deepActiveElement } from './canvas-focus.js';

/** Over every block, whatever number it has, and under the dashed box of a drag (layout.css). */
const OVER = 2147483646;
/** A block lower than this has room for only one handle of 24 px on its side, in px. */
const LOW = 48;
const LINE = '1px solid var(--ui-ring-border)';

/** @typedef {{ pointed: '' | 'mouse' | 'touch', drawn: string, node?: HTMLElement, low?: boolean,
 *   sized?: ResizeObserver, listens?: boolean, listen?: () => void }} Mark */
/** @type {WeakMap<HTMLElement, Mark>} */
const marks = new WeakMap();

/** How the author last pointed, or that the keyboard came after: the line round a chosen block is thicker then, to
 * show where the keyboard is. (Chrome's own :focus-visible holds after a press with the mouse too.) What shows the
 * handles is this as well, not what the machine can do. The faint line under the pointer goes at a key, until the
 * pointer moves: a key can bring another block under it. @param {HTMLElement} canvas @returns {Mark} */
function markOf(canvas) {
  const known = marks.get(canvas);
  if (known) return known;
  /** @type {Mark} */ const mark = { pointed: '', drawn: '' };
  marks.set(canvas, mark);
  const point = (/** @type {Mark['pointed']} */ how) => {
    if (how === mark.pointed) return;
    mark.pointed = how;
    if (how) canvas.setAttribute('data-pointed', how);
    else canvas.removeAttribute('data-pointed');
    draw(canvas);
  };
  const kind = (/** @type {PointerEvent} */ { pointerType: type }) => !type || type === 'mouse' ? 'mouse' : 'touch';
  let last = '';
  const heard = {
    pointerdown: (/** @type {PointerEvent} */ ev) => point(kind(ev)),
    keydown(/** @type {KeyboardEvent} */ { key }) {
      // Alt during a drag makes a copy, and alone it is no way to move about.
      if (key === 'Alt') return;
      point('');
      canvas.toggleAttribute('data-keys', true);
    },
    pointermove(/** @type {PointerEvent} */ ev) {
      // The browser sends a move also when the page scrolls under a pointer that stands still.
      const at = `${ev.clientX} ${ev.clientY}`;
      if (at === last) return;
      last = at;
      if (canvas.hasAttribute('data-keys')) canvas.toggleAttribute('data-keys', false);
      if (mark.pointed === 'touch' && kind(ev) === 'mouse') point('mouse');
    },
  };
  // Tab, a press or a move of the mouse can come from anywhere on the page. An editor that is taken down stops
  // listening at the next of them, and starts again when it is drawn again.
  const doc = canvas.ownerDocument;
  const hear = (/** @type {any} */ ev) => {
    if (canvas.isConnected) return heard[/** @type {keyof typeof heard} */ (ev.type)](ev);
    mark.listens = false;
    for (const type of Object.keys(heard)) doc.removeEventListener(type, hear, true);
  };
  mark.listen = () => {
    if (mark.listens) return;
    mark.listens = true;
    for (const type of Object.keys(heard)) doc.addEventListener?.(type, hear, true);
  };
  for (const type of ['focusin', 'focusout']) canvas.addEventListener(type, () => draw(canvas));
  return mark;
}

/** Shows on a low block only the handle of its width, halfway down. The browser tells the height, before it paints.
 * @param {Mark} mark @param {HTMLElement | undefined} node the one block that is chosen */
function watchHeight(mark, node) {
  const apply = () => {
    for (const handle of /** @type {NodeListOf<HTMLElement>} */ (mark.node?.querySelectorAll('[data-resize]') ?? [])) {
      if (handle.dataset.resize !== 'e') handle.style.display = mark.low ? 'none' : '';
      else handle.style.top = mark.low ? 'calc(50% - 4px)' : handle.dataset.top ??= handle.style.top;
    }
  };
  if (node === mark.node) return apply();
  mark.sized?.disconnect();
  Object.assign(mark, { node, low: false, sized: undefined });
  const Observer = node?.ownerDocument.defaultView?.ResizeObserver;
  if (!node || !Observer) return;
  mark.sized = new Observer((seen) => {
    const size = seen?.[0]?.borderBoxSize?.[0];
    if (!size) return;
    mark.low = size.blockSize < LOW;
    apply();
  });
  mark.sized.observe(node, { box: 'border-box' });
}

/** Draws the mark again after what is chosen, where, or where focus is has changed. @param {HTMLElement} canvas */
export function frameChosen(canvas) {
  const mark = markOf(canvas);
  mark.listen?.();
  const blocks = /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
  const chosen = blocks.filter((node) => node.getAttribute('aria-selected') === 'true');
  const [top, left, bottom, right] = around(chosen), many = chosen.length > 1;
  const alone = many && !blocks.some((node) => {
    const a = areaOf(node);
    return !chosen.includes(node) && a[0] < bottom && top < a[2] && a[1] < right && left < a[3];
  });
  canvas.toggleAttribute('data-many', many);
  canvas.toggleAttribute('data-together', alone);
  watchHeight(mark, many ? undefined : chosen[0]);
  draw(canvas);
}

const areaOf = (/** @type {HTMLElement} */ node) => (node.getAttribute('data-area') ?? '').split(',').map(Number);
const around = (/** @type {HTMLElement[]} */ nodes) => [0, 1, 2, 3].map((i) =>
  Math[i < 2 ? 'min' : 'max'](...nodes.map((node) => areaOf(node)[i])));

/** @param {HTMLElement} canvas */
function draw(canvas) {
  const mark = markOf(canvas), old = [...canvas.querySelectorAll('[data-slot="agility-chosen"]')];
  const blocks = /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
  const chosen = blocks.filter((node) => node.getAttribute('aria-selected') === 'true');
  const together = canvas.hasAttribute('data-together'), focus = chosen.length ? deepActiveElement(canvas) : null;
  // One that stands higher than the rest could hide the line of another.
  const raised = chosen.length > 0 && blocks.some((node) => Number(node.style.zIndex) > 1);
  /** @type {[number[], boolean][]} where a line goes, and whether it is the keyboard's */
  const lines = together ? [[around(chosen), false]] : [];
  for (const node of chosen) {
    const keys = !mark.pointed && focus === node;
    // While its words are written, the text has the line.
    const writing = focus && focus !== node && node.contains(focus);
    if (keys ? raised || chosen.length > 1 : raised && !together && !writing) lines.push([areaOf(node), keys]);
  }
  const now = JSON.stringify(lines);
  if (now === mark.drawn && old.length === lines.length) return;
  mark.drawn = now;
  for (const node of old) node.remove();
  for (const [[top, left, bottom, right], keys] of lines) {
    const line = canvas.ownerDocument.createElement('div');
    line.dataset.slot = 'agility-chosen';
    line.setAttribute('aria-hidden', 'true');
    line.style.cssText = `z-index:${OVER};pointer-events:none;border:${LINE}${keys ? `;outline:${LINE}` : ''}`;
    line.style.gridRow = `${top} / ${bottom}`;
    line.style.gridColumn = `${left} / ${right}`;
    canvas.append(line);
  }
}
