// What is in the hand: a block as it is drawn, over the page, and words on a sheet of paper.
import { PAPER } from './prose.js';

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
/** The air on the sheet round what lies on it, in px. */
export const SIDE = 16, ABOVE = 12;

export const contentOf = (/** @type {Element} */ node) => /** @type {HTMLElement | null} */ (node.firstElementChild);
export const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
export const isWords = (/** @type {Element} */ content) => /^(p|h\d|ul|ol|blockquote)$/.test(content.localName);
/** @param {HTMLElement} canvas */
export const blocksOf = (canvas) =>
  /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
/** @param {Element | null} node @returns {Edges | undefined} */
export const boxOf = (node) => node?.getBoundingClientRect();

const WHOLE = 'position:absolute;box-sizing:border-box;border-radius:10px;';

/** The sheet of paper that carried words lie on, so that they aren't read together with what is under them: a wide
 * shade far under it, and a close one at its edge. In the dark a shadow isn't seen, so there the sheet is a little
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
    + 'box-shadow:0 0 0 1px var(--ui-ring),0 2px 5px 0 var(--ui-ring)';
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

/** A picture of `node` where it is seen, in `layer`, and words on their sheet. All of it is there at once, and the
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
  if (words && isWords(words)) place.append(sheetFor(words, words.getBoundingClientRect(), box, undefined, far));
  // The hand has it: neither its handle nor those of its size.
  for (const part of copy.querySelectorAll('[data-grip], [data-resize]')) part.remove();
  place.append(copy);
  layer.append(place);
  return { copy, place };
}
