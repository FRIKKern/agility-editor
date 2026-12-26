// What is in the hand: a block as it is drawn, on a sheet of paper that lies over the page.
import { PAPER } from './prose.js';

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
/** The air on the sheet round what lies on it, and the sheet's own edge outside that, in px. */
export const SIDE = 16, ABOVE = 12, RING = 1;
/** The boxes a browser is sure to move with a transform. An inline one stays where it is. */
const BOX = /^(block|flow-root|list-item|table|flex|grid|inline-.+)$/;

export const contentOf = (/** @type {Element} */ node) => /** @type {HTMLElement | null} */ (node.firstElementChild);
export const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
export const isWords = (/** @type {Element} */ content) => /^(p|h\d|ul|ol|blockquote)$/.test(content.localName);
/** @param {HTMLElement} canvas */
export const blocksOf = (canvas) =>
  /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
/** @param {Element | null} node @returns {Edges | undefined} */
export const boxOf = (node) => node?.getBoundingClientRect();

/** Whether `node` can lie on paper: what it shows is one thing, and one that glides. Words without a box of their own
 * stay behind, and so does what stands beside the first, as the box of an open label or a hint: the paper would go home
 * without them. Such a block has none. @param {HTMLElement} node */
export function takesPaper(node) {
  const [content, ...beside] = node.children, win = node.ownerDocument.defaultView;
  return !!content && BOX.test(win?.getComputedStyle(content).display ?? '')
    && beside.every((part) => part.matches('[data-grip], [data-resize], [aria-hidden=true]'));
}

/** How far the paper of `node`, with a rim of `more` px round it, comes out of the block: up, right, down and left.
 * @param {HTMLElement} node @param {number} more */
export function paperPast(node, more) {
  const at = boxOf(contentOf(node)), own = boxOf(node);
  if (!at || !own || !takesPaper(node)) return [0, 0, 0, 0];
  return [own.top - at.top + ABOVE, at.right - own.right + SIDE, at.bottom - own.bottom + ABOVE,
    own.left - at.left + SIDE].map((far) => Math.max(0, far + RING + more));
}

const WHOLE = 'position:absolute;box-sizing:border-box;border-radius:10px;';

/** The sheet of paper that a carried block lies on, so that its words aren't read together with what is under them: a
 * wide shade far under it, and a close one at its edge. In the dark a shadow isn't seen, so there the sheet is a little
 * lighter than the page. In forced colours only its edge is left, which has no colour of its own else.
 * @param {Element} words @param {Edges} at where they are @param {Edges} box their block @param {HTMLElement} [node]
 * @param {boolean} [far] whether it is in the hand, and not on its way past what is */
export function sheetFor(words, at, box, node, far = true) {
  const doc = words.ownerDocument, sheet = doc.createElement('div'), paper = doc.createElement('div');
  sheet.setAttribute('aria-hidden', 'true');
  Object.assign(sheet.style, { position: 'absolute', boxSizing: 'border-box', pointerEvents: 'none',
    left: `${at.left - box.left - (node?.clientLeft ?? 0) - SIDE}px`, width: `${at.right - at.left + 2 * SIDE}px`,
    top: `${at.top - box.top - (node?.clientTop ?? 0) - ABOVE}px`, height: `${at.bottom - at.top + 2 * ABOVE}px` });
  paper.style.cssText = `${WHOLE}inset:0;border:1px solid transparent;`
    + `box-shadow:0 0 0 ${RING}px var(--ui-ring),0 2px 5px 0 var(--ui-ring)`;
  paper.style.background = `light-dark(var(--agility-ground, ${PAPER}), var(--ui-muted-hover, var(--ui-muted)))`;
  if (far) {
    const shade = doc.createElement('div');
    shade.style.cssText = `${WHOLE}inset:14px 10px 0;opacity:.3;`
      + 'box-shadow:0 14px 34px 0 light-dark(var(--ui-ring-border),transparent)';
    sheet.append(shade);
  }
  sheet.append(paper);
  return sheet;
}

/** An empty canvas, drawn as `canvas` is, with its type and its measures, and nothing else of it.
 * @param {HTMLElement} canvas */
export function emptyLike(canvas) {
  const layer = /** @type {HTMLElement} */ (canvas.cloneNode(false));
  for (const name of ['id', 'role', 'tabindex', 'aria-label', 'aria-description']) layer.removeAttribute(name);
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  Object.assign(layer.style, { position: 'absolute', left: '0', top: '0', height: '0', minHeight: '0', margin: '0',
    padding: '0', border: '0', display: 'block', background: 'none', overflow: 'visible', pointerEvents: 'none',
    width: `${canvas.getBoundingClientRect().width}px` });
  return layer;
}

/** A picture of `node` where it is seen, in `layer`, on its sheet if it takes one. All of it is there at once, and the
 * words stand where they stood. The place has the block's own layer, and not the copy: under the page it would lie
 * under its paper too. @param {HTMLElement} layer @param {HTMLElement} node @param {boolean} [far] (`sheetFor`) */
export function picture(layer, node, far) {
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
    top: `${box.top - base.top}px`, width: `${box.width}px`, zIndex: node.style.zIndex });
  Object.assign(copy.style, { zIndex: '', boxSizing: 'border-box', margin: '0', gridArea: 'auto', background: 'none',
    height: `${box.height}px`, transform: '', opacity: '' });
  // An article gives its own blocks their column, and the words under a picture their type (../chrome/layout.css).
  const { article } = layer.dataset;
  if (article !== undefined) place.dataset.article = article;
  const words = contentOf(node);
  if (words && takesPaper(node)) place.append(sheetFor(words, words.getBoundingClientRect(), box, undefined, far));
  // The hand has it: neither its handle nor those of its size.
  for (const part of copy.querySelectorAll('[data-grip], [data-resize]')) part.remove();
  place.append(copy);
  layer.append(place);
  return { copy, place };
}
