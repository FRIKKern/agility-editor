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

/** @typedef {{ drawn: string, node?: HTMLElement, low?: boolean, sized?: ResizeObserver, listen: () => void,
 *   stop: () => void }} Mark */
/** @type {WeakMap<HTMLElement, Mark>} */
const marks = new WeakMap();

/** `data-keys` on the canvas says that a key came after the last press: the line round the chosen block is thicker
 * then, to show where the keyboard is. (Chrome's own :focus-visible holds after a press with the mouse too.) It is
 * empty until the pointer moves, and the faint line under the pointer is away so long: a key can bring another block
 * under it. @param {HTMLElement} canvas @returns {Mark} */
function markOf(canvas) {
  const known = marks.get(canvas);
  if (known) return known;
  const doc = canvas.ownerDocument;
  let last = '', listens = false;
  canvas.setAttribute('data-keys', 'before');
  const press = () => {
    if (!canvas.hasAttribute('data-keys')) return;
    canvas.removeAttribute('data-keys');
    draw(canvas);
  };
  const key = (/** @type {KeyboardEvent} */ ev) => {
    // Alt during a drag makes a copy, and alone it is no way to move about.
    if (ev.key === 'Alt') return;
    const pressed = !canvas.hasAttribute('data-keys');
    canvas.setAttribute('data-keys', '');
    if (pressed) draw(canvas);
  };
  const move = (/** @type {PointerEvent} */ { clientX, clientY }) => {
    // The browser sends a move also when the page scrolls under a pointer that stands still.
    const at = `${clientX} ${clientY}`;
    if (at !== last && canvas.getAttribute('data-keys') === '') canvas.setAttribute('data-keys', 'before');
    last = at;
  };
  // Tab, a press or a move of the mouse can come from anywhere on the page.
  /** @type {[string, any][]} */ const heard = [['pointerdown', press], ['keydown', key], ['pointermove', move]];
  /** @type {Mark} */ const mark = {
    drawn: '',
    listen() {
      if (listens || !canvas.isConnected) return;
      listens = true;
      for (const [type, hear] of heard) doc.addEventListener?.(type, hear, true);
    },
    stop() {
      listens = false;
      for (const [type, hear] of heard) doc.removeEventListener?.(type, hear, true);
      mark.sized?.disconnect();
      mark.node = mark.sized = undefined;
    },
  };
  marks.set(canvas, mark);
  for (const type of ['focusin', 'focusout']) canvas.addEventListener(type, () => draw(canvas));
  return mark;
}

/** The editor is taken down. Drawn again, it listens again. @param {HTMLElement} canvas */
export const stopMark = (canvas) => marks.get(canvas)?.stop();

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
  mark.listen();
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
    const keys = canvas.hasAttribute('data-keys') && focus === node;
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
