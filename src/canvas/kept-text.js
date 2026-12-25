// An open text is the author's until they leave it. When something else draws the page again (a save's answer, a field,
// another author's step), the block it is in is never taken out or moved: the other blocks are put in before and after
// it, and what stands round the text is brought up to date. A browser takes the caret, its own Undo and a letter that
// is being composed from an element that is taken out, also when it is put back at once.
import { deepActiveElement } from './canvas-focus.js';
import { cleanText } from './clean-text.js';
import { keepRoom as keepPictures } from './picture-room.js';
import { askedOnce, counts, followsBack, forText, onlyLocked } from './refused-text.js';
import { lineBelow } from './text-line.js';

const TEXT = '[data-slot="agility-text"]', BLOCK = '[data-slot="agility-block"]';
/** How an open text follows the page (element/others-words.js). `stays`: whether its block still takes its words.
 * `redrawn`: the page is drawn round it. `returned`: the author is in it again. `closed`: it is closed, and `draw`,
 * which draws the page, is needed then.
 * @typedef {{ stays: () => boolean, redrawn?: (box: HTMLTextAreaElement) => void, returned?: () => void,
 *   closed?: () => void, again?: () => void, undone?: () => void, draw?: () => void, below?: () => string,
 *   met?: boolean, refused?: string, seen?: number, away?: boolean, waits?: boolean,
 *   page?: () => object | null, on?: object | null }} Follows
 * `below`: the block a new paragraph stands below now. `refused`: what the author finished, and wasn't taken. It is
 *   sent again as the page is drawn, unless they are in the text and it doesn't just wait (`waits`) for another step,
 *   or nothing has happened since (refused-text.js). `seen`: what they had done by then, `on`: the page then.
 * `again`: it wasn't taken, and is still open.
 * `met`: somebody else has changed it too, so it never is. `away`: the page's own Undo or Redo is on its way, and
 *   is to end it. `undone`: that step is taken. */
/** `host`: the element whose words the text stands for (text-host.js). `may`: whether it still may stay. `top`: where
 * in the window the author saw it as the drawing began.
 * @typedef {{ host: HTMLElement, edit: import('./text-edit.js').TextEdit, may: () => boolean, top?: number }} Stay */
/** @type {WeakMap<Element, Stay>} */ const stays = new WeakMap();

/** From when the text stands in the page. @param {HTMLTextAreaElement} box @param {HTMLElement} host
 * @param {Stay['edit']} edit @param {() => boolean} open
 * @returns {{ refused: (why: string) => void, asked: () => boolean, back: () => boolean,
 *   takesCaret: (answered?: HTMLElement) => boolean }} notes that its words were refused, says whether they aren't to
 *   be asked for again yet, whether the box holds them still, and whether it takes the caret from its block, as it is
 *   put back, or as the box that was `answered`: not when letters wait for it, nor a click before the answer,
 *   and words that only wait for another step have none yet.
 *   A text that was emptied holds none: sent from the page again, it would delete the paragraph */
export function staysOpen(box, host, edit, open) {
  const here = () => !edit.waits && deepActiveElement(box) === box;
  const acts = counts(box), asked = () => askedOnce(box, edit, acts());
  stays.set(box, { host, edit,
    may: () => open() && edit.stays() && (edit.met || box.value !== edit.refused || here() || asked()) });
  let left = false;
  box.addEventListener('blur', () => { left = true; });
  box.addEventListener('focus', () => {
    if (!left) return; // it opens
    edit.refused = undefined;
    edit.returned?.();
  });
  const back = () => asked() || (edit.stays() && box.value === edit.refused && !!cleanText(box.value, true));
  const node = /** @type {HTMLElement} */ (box.closest(BLOCK));
  followsBack(node.parentElement, box, () => open() && back());
  const takesCaret = (/** @type {HTMLElement | undefined} */ answered) => {
    const at = answered ? /** @type {HTMLElement} */ (answered.closest(BLOCK)) : node;
    return !(answered && edit.waits) && deepActiveElement(at) === at && !forText(at, !!answered);
  };
  return { asked, back, takesCaret, refused(why) {
    [edit.seen, edit.on] = [onlyLocked(why) ? undefined : acts(), edit.page?.()];
  } };
}

/** @param {Element} box */
export const editOf = (box) => stays.get(box)?.edit;
/** Whether an open text holds what the page hasn't. @param {Element} box */
export function textHolds(box) {
  const edit = editOf(box);
  return !edit || box.hasAttribute('data-asks') || box.hasAttribute('data-composing')
    || /** @type {HTMLTextAreaElement} */ (box).value !== edit.words;
}

/** The page is unlocked: words that were left while it was locked are sent as it is drawn. A text the author is in
 * stays.
 * @param {Element} editor */
export function unlocked(editor) {
  const left = [...editor.querySelectorAll(TEXT)].find((box) => deepActiveElement(box) !== box
    && editOf(box)?.refused === /** @type {HTMLTextAreaElement} */ (box).value && editOf(box)?.seen === undefined);
  if (left) editOf(left)?.draw?.();
}

/** The page's own Undo and Redo end an open text: it closes as their step is drawn (end-text.js), and not before, when
 * an app takes its time to answer. If the step isn't taken after all, the text stays (`stepOver`).
 * @param {Element} box @param {() => boolean} step @returns {boolean} whether the step was taken */
export function drawnAway(box, step) {
  const edit = editOf(box);
  if (edit) edit.away = true;
  const took = step();
  if (!took && edit) edit.away = false;
  return took;
}

/** A step that was to close an open text is `done`, and drawn next, or it isn't coming: it was refused or cancelled.
 * @param {HTMLElement | null} canvas @param {boolean} done */
export function stepOver(canvas, done) {
  for (const box of canvas?.querySelectorAll(TEXT) ?? []) {
    const edit = editOf(box);
    if (!edit?.away) continue;
    edit.away = false;
    if (done) edit.undone?.();
  }
}

/** The open text that stays when `canvas` is drawn in `frame`: the one the author is in, if there are two. In another
 * frame the page has another layout, and the text is finished first. One that waits for an app's answer is finished
 * already, and takes letters until then (late-letters.js), so it stays.
 * @param {HTMLElement} canvas @param {string} frame @returns {HTMLElement | null} */
export function keptText(canvas, frame) {
  const same = canvas.dataset.frame === frame;
  const open = /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll(TEXT)])
    .filter((box) => (same || 'asks' in box.dataset) && stays.get(box)?.may()), focus = deepActiveElement(canvas);
  const box = open.find((each) => each === focus) ?? open[0] ?? null, stay = box && stays.get(box);
  if (!stay) return null;
  const { top = 0, bottom = 0 } = box.getBoundingClientRect?.() ?? {};
  const seen = box === focus && bottom > 0 && top < (box.ownerDocument.defaultView?.innerHeight ?? 0);
  stay.top = seen ? top : undefined;
  return box;
}

/** Keeps the room of the pictures just drawn, and the text the author is in where they saw it, whatever came or went
 * over it. @param {HTMLElement} canvas @param {HTMLElement | null} box */
export function keepRoom(canvas, box) {
  keepPictures(canvas);
  const stay = box?.isConnected ? stays.get(box) : undefined, top = stay?.top, win = canvas.ownerDocument.defaultView;
  stay?.edit.redrawn?.(/** @type {HTMLTextAreaElement} */ (box));
  if (!box || !win || top === undefined) return;
  const moved = box.getBoundingClientRect().top - top;
  if (!moved) return;
  let around = canvas.parentElement;
  while (around && around !== around.ownerDocument.body && !(around.scrollHeight > around.clientHeight
    && /auto|scroll/.test(win.getComputedStyle(around).overflowY))) around = around.parentElement;
  (around && around !== around.ownerDocument.body ? around : win).scrollBy({ top: moved, behavior: 'instant' });
}

/** What `old` is in `fresh`. A block's own first part can have another tag now, as a heading of another level: the text
 * would close if its element were changed, so that waits until the author has left it.
 * @param {Element} old @param {Element} fresh */
const twinOf = (old, fresh) => [...fresh.children].find(({ localName }) => localName === old.localName)
  ?? (fresh.matches(BLOCK) ? fresh.firstElementChild ?? undefined : undefined);

/** Gives `old` what `fresh` is dressed in. How low a block is (chosen-frame.js) is measured, and still true.
 * @param {HTMLElement} old @param {Element} fresh */
function dress(old, fresh) {
  for (const { name } of [...old.attributes]) {
    if (name !== 'data-low' && !fresh.hasAttribute(name)) old.removeAttribute(name);
  }
  for (const { name, value } of [...fresh.attributes]) {
    if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  }
}

/** Makes `old` as `fresh`, all but the text and the way in to it.
 * @param {HTMLElement} old @param {Element} fresh @param {HTMLElement} box @param {HTMLElement} host */
function renew(old, fresh, box, host) {
  const { position } = old.style;
  dress(old, fresh);
  if (old === host) old.style.position = position; // the text can be laid over the words (text-host.js)
  // The words there are the text's until it closes. A picture without a caption lends the text its lower edge.
  if (old === host && host.localName !== 'figure') return;
  /** @type {Map<Element, Element>} */ const twins = new Map();
  for (const part of /** @type {HTMLElement[]} */ ([...old.children])) {
    if (!part.contains(box) && !part.contains(host)) { part.remove(); continue; }
    const twin = part === box || 'draft' in box.dataset ? undefined : twinOf(part, fresh);
    if (!twin) continue;
    twins.set(twin, part);
    renew(part, twin, box, host);
  }
  let next = old.firstElementChild;
  for (const part of [...fresh.children]) {
    const mine = twins.get(part);
    if (mine) next = mine.nextElementSibling;
    // A caption somebody else has written, where the author writes one.
    else if (old !== host || part.localName !== 'figcaption') old.insertBefore(part, next);
  }
}

/** Puts the block of the open text among those just drawn, in the place of the new one, which it is made like.
 * @param {HTMLElement} box @param {HTMLElement[]} nodes
 * @returns {HTMLElement | null} the block, or null when it is gone, or another text has its place */
function keepBlock(box, nodes) {
  const node = /** @type {HTMLElement | null} */ (box.closest(BLOCK)), stay = stays.get(box);
  const id = stay?.edit.below?.() ?? node?.dataset.blockId;
  const at = nodes.findIndex(({ dataset }) => dataset.blockId === id);
  // Finished as when it is left, before it goes.
  if (!node || !stay || at < 0) { box.dispatchEvent(new Event('blur')); return null; }
  // Another open text stands there already. Made like it, or like itself, the block would take that one out.
  if (nodes[at].parentNode) return null;
  const { host, edit } = stay, tag = node.firstElementChild?.localName;
  if (!('draft' in box.dataset) && tag !== nodes[at].firstElementChild?.localName) edit.closed = edit.draw;
  renew(node, nodes[at], box, host);
  if ('draft' in box.dataset) lineBelow(node, host);
  nodes[at] = node;
  return node;
}

/** The same for each text that waits for an app's answer, when the author is in another one.
 * @param {HTMLElement} canvas @param {HTMLElement[]} nodes @param {HTMLElement | null} open
 * @returns {HTMLElement | null} the block of `open` */
export function keepBlocks(canvas, nodes, open) {
  const kept = open && keepBlock(open, nodes);
  for (const box of /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll(TEXT)])) {
    if (box !== open && 'asks' in box.dataset && stays.get(box)?.may()) keepBlock(box, nodes);
  }
  return kept;
}

/** Puts the blocks on the page, round the one that stayed if there is one. @param {HTMLElement} canvas
 * @param {HTMLElement[]} nodes @param {HTMLElement | null} kept */
export function putBlocks(canvas, nodes, kept) {
  let before = kept;
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i] === kept) before = null;
    else if (before) before.before(nodes[i]);
    else canvas.append(nodes[i]);
  }
}
