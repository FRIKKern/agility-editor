// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: updateMove's held block, and the Layers list's row, whose copy follows the pointer and flies home while
// the others slide. There the block itself is moved. Here a picture of it is, over the whole page, since the block's
// own box is measured to find the place under the pointer: it stays, dashed, where the block was. An app may have to
// approve the drop, and until it does the picture stays where it was let go. Only what is seen: nothing here is stored.
import { dragAxis } from '../core/gesture/drag-axis.js';
import { isCalm, MOTION } from './motion.js';
import { PAPER } from './prose.js';

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
/** The room to the grid's right side, in px. */
const RIGHT = 4;
const LAYER = { position: 'fixed', left: '0', top: '0', height: '0', minHeight: '0', margin: '0', padding: '0',
  border: '0', display: 'block', background: 'none', overflow: 'visible', zIndex: '2147483647', pointerEvents: 'none',
  willChange: 'transform' };

const contentOf = (/** @type {Element} */ node) => /** @type {HTMLElement | null} */ (node.firstElementChild);
const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
const clamp = (/** @type {number} */ v, /** @type {number} */ low, /** @type {number} */ high) =>
  Math.max(Math.min(low, 0), Math.min(v, Math.max(high, 0)));
const isWords = (/** @type {Element} */ content) => /^(p|h\d|ul|ol|blockquote)$/.test(content.localName);
/** @param {HTMLElement} canvas */
const blocksOf = (canvas) => /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
/** @param {Element | null} node @returns {Edges | undefined} */
const boxOf = (node) => node?.getBoundingClientRect();

/** The blocks go from where they were seen to where they are now. All are read before any is moved, so the page is
 * laid out once. @param {HTMLElement} canvas @param {Map<string, Edges>} was @param {Set<string>} held */
function slide(canvas, was, held) {
  const { innerHeight = 0 } = canvas.ownerDocument.defaultView ?? {};
  if (isCalm(canvas.ownerDocument)) return;
  const moves = blocksOf(canvas).flatMap((node) => {
    const from = was.get(idOf(node)), content = contentOf(node), to = boxOf(content);
    if (!from || !to || !content.animate) return [];
    const x = from.left - to.left, y = from.top - to.top;
    const seen = [from, to].some(({ top, bottom }) => bottom > 0 && top < innerHeight);
    return seen && Math.hypot(x, y) >= 1 ? [{ node, content, x, y, carried: held.has(idOf(node)) }] : [];
  });
  for (const { node, content, x, y, carried } of moves) {
    const how = { duration: carried ? MOTION.land : MOTION.makeRoom, easing: MOTION.ease };
    const paper = carried && isWords(content) ? { background: PAPER, boxShadow: `0 0 0 8px ${PAPER}` } : {};
    content.animate([{ ...paper, transform: `translate(${x}px, ${y}px)` }, { ...paper, transform: 'none' }], how);
    if (carried) node.animate([{ zIndex: 2147483645 }, { zIndex: 2147483645 }], how);
  }
}

/** A picture of `node` where it is seen, in `layer`. @param {HTMLElement} layer @param {HTMLElement} node */
function picture(layer, node) {
  const box = node.getBoundingClientRect(), base = layer.getBoundingClientRect();
  const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
  // What is written and not yet in the page isn't cloned.
  const texts = node.querySelectorAll('textarea, input');
  copy.querySelectorAll('textarea, input').forEach((text, i) => {
    /** @type {HTMLInputElement} */ (text).value = /** @type {HTMLInputElement} */ (texts[i]).value;
  });
  copy.removeAttribute('data-selected');
  copy.setAttribute('aria-selected', 'false');
  // A place as wide as the block's own: its measures in per cent go by that.
  const place = node.ownerDocument.createElement('div');
  Object.assign(place.style, { position: 'absolute', left: `${box.left - base.left}px`,
    top: `${box.top - base.top}px`, width: `${box.width}px` });
  Object.assign(copy.style, { boxSizing: 'border-box', margin: '0', gridArea: 'auto', background: 'none',
    height: `${box.height}px` });
  // Words are read against the page's own paper, and not against the words they are carried over.
  const words = contentOf(copy);
  if (words && isWords(words)) {
    Object.assign(words.style, { background: PAPER, boxShadow: `0 0 0 8px ${PAPER}` });
  }
  place.append(copy);
  layer.append(place);
  return copy;
}

/** Takes `nodes` in the hand. @param {HTMLElement} canvas @param {HTMLElement[]} nodes @param {boolean} copy they stay
 * where they are, and what is let go is new */
export function holdBlocks(canvas, nodes, copy) {
  const win = canvas.ownerDocument.defaultView, grid = canvas.getBoundingClientRect(), held = new Set(nodes.map(idOf));
  const home = nodes.map((node) => boxOf(contentOf(node))).filter((box) => box !== undefined);
  const start = win?.scrollY ?? 0, scrolled = () => (win?.scrollY ?? 0) - start;
  const least = (/** @type {'left' | 'top'} */ side) => Math.min(...home.map((box) => box[side]));
  const most = (/** @type {'right' | 'bottom'} */ side) => Math.max(...home.map((box) => box[side]));
  // The hand can't take them out of the grid.
  const room = { left: grid.left - least('left'), right: grid.right - RIGHT - most('right'),
    top: grid.top - least('top'), bottom: grid.bottom - most('bottom') };
  // Drawn as the canvas is, with its type and its measures, and nothing else of it.
  const layer = /** @type {HTMLElement} */ (canvas.cloneNode(false));
  for (const name of ['id', 'role', 'tabindex', 'aria-label', 'aria-description']) layer.removeAttribute(name);
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  layer.dataset.held = '';
  Object.assign(layer.style, LAYER, { width: `${grid.width}px` });
  canvas.after(layer);
  const pictures = nodes.map((node) => picture(layer, node));
  const old = nodes.map(({ style }) => ({ outline: style.outline, opacity: style.opacity }));
  const show = (/** @type {boolean} */ on) => nodes.forEach((node, i) => {
    Object.assign(node.style, on ? old[i] : { outline: '1px dashed var(--ui-ring-border)', opacity: '1' });
    if (copy) return;
    for (const part of /** @type {Iterable<HTMLElement>} */ (node.children)) {
      part.style.visibility = on ? '' : 'hidden';
    }
  });
  show(false);
  /** @type {(() => void) | undefined} */ let stopWaiting;

  function release() {
    stopWaiting?.();
    stopWaiting = undefined;
    layer.remove();
    show(true);
  }

  /** From where they were seen to where they are. @param {Map<string, Edges>} was */
  function land(was) {
    const carried = pictures.map((each) => boxOf(contentOf(each)));
    release();
    if (!copy) nodes.forEach((node, i) => { if (carried[i]) was.set(idOf(node), carried[i]); });
    else {
      // The ones that were taken never left. The new ones come from the hand, in the same order.
      held.clear();
      const fresh = blocksOf(canvas).filter((node) => !was.has(idOf(node)));
      fresh.forEach((node, i) => { if (carried[i]) { was.set(idOf(node), carried[i]); held.add(idOf(node)); } });
    }
    slide(canvas, was, held);
  }

  return {
    /** @param {number} dx @param {number} dy how far the pointer has come in the window @param {boolean} shift */
    follow(dx, dy, shift) {
      const down = scrolled(), axis = dragAxis(dx, dy + down, shift);
      const x = axis === 'cols' ? 0 : clamp(dx, room.left, room.right);
      const y = axis === 'rows' ? 0 : clamp(dy + down, room.top, room.bottom);
      // On whole pixels of the screen, so the words stay sharp in the hand.
      const dots = win?.devicePixelRatio || 1, whole = (/** @type {number} */ at) => Math.round(at * dots) / dots;
      layer.style.transform = `translate(${whole(x)}px, ${whole(y - down)}px)`;
    },
    /** They are let go. `store` stores the drop; without it they fly home.
     * @param {() => void} [store] @param {() => boolean} [waits] whether an app has the drop, and hasn't answered */
    letGo(store, waits) {
      const was = new Map(blocksOf(canvas).flatMap((node) => {
        const box = boxOf(contentOf(node));
        return box ? [[idOf(node), box]] : [];
      }));
      store?.();
      const editor = canvas.parentElement, Observer = win?.MutationObserver, [first] = nodes;
      // In the next frame, before it is drawn: the page may scroll to what was dropped, and then all of it slides.
      const soon = () => win?.requestAnimationFrame ? win.requestAnimationFrame(() => land(was)) : land(was);
      if (!store || !first?.isConnected || !Observer || !waits?.()) { soon(); return; }
      // The page is drawn again when the app has answered, whatever it said. A no that draws nothing is an error only.
      const answered = () => { if (!first.isConnected || !waits()) land(was); };
      const observer = new Observer(answered), refused = () => setTimeout(answered);
      observer.observe(canvas, { childList: true });
      editor?.addEventListener('bp-agility:error', refused);
      stopWaiting = () => { observer.disconnect(); editor?.removeEventListener('bp-agility:error', refused); };
    },
    release,
  };
}
