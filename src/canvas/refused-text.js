// An app said no to the words of an open text. They are asked for once: again only after the author has done something
// in the editor, or a step has changed the page, whoever made it; never because the page is drawn. With two such texts
// open, each no draws the page, and they would take turns for ever. A no changes nothing on it. A locked page is no
// answer from the app, nor is a save before them that failed or was overtaken while it was locked: the words are asked
// for again as the page is drawn, and once it is unlocked.

/** Why words aren't taken while the page is locked. */ export const LOCKED = 'the editor is read-only';
/** And why not after they waited for a save. */ export const UNSAVED = 'the previous save did not complete';
/** Why, when an app or the page's own rules said no. */ export const NO = 'the editor refused the edit';
/** And why they never will be. */ export const NEVER = 'it can’t be changed here';
/** Nor while the block is as somebody else has made it. */
export const NOT_HERE = 'this text can’t be written in here any more';
/** Whether nobody has said no to the words themselves. @param {string} why */
export const onlyLocked = (why) => why === LOCKED || why === UNSAVED;

/** @typedef {{ refused?: string, waits?: boolean, seen?: number, stays: () => boolean,
 *   page?: () => object | null, on?: object | null }} Refused `page`: another object after each step; `on`: it, then */
/** What the author has done in each editor. @type {WeakMap<Element, { done: number }>} */ const acts = new WeakMap();

/** @param {Element} box */
function actsIn(box) {
  const canvas = box.closest('[data-slot="agility-canvas"]'), editor = canvas?.parentElement ?? canvas;
  if (!editor) return undefined;
  let act = acts.get(editor);
  if (!act) {
    const now = act = { done: 0 };
    acts.set(editor, now);
    for (const type of ['pointerdown', 'keydown']) editor.addEventListener(type, () => { now.done++; }, true);
  }
  return act;
}

/** Looks at what the author does, from when a text opens. @param {Element} box @returns {() => number} */
export function counts(box) {
  const act = actsIn(box);
  return () => act?.done ?? 0;
}

/** Whether something waits for a text in a block, by canvas; or only whether `letters` do.
 * @type {WeakMap<Element, (id: string, letters: boolean) => boolean>} */
const waits = new WeakMap();
/** A click, or letters after it, can wait for the text of a block (../element/kept-letters.js).
 * @param {Element} canvas @param {(id: string, letters: boolean) => boolean} has */
export const waitsFor = (canvas, has) => { waits.set(canvas, has); };
/** Whether something waits for a text in the block `node`. What the author types next belongs after it, so a refused
 * text that is put back there must not take the caret from the block. @param {HTMLElement} node
 * @param {boolean} letters whether only letters count */
export const forText = (node, letters) => !!(node.parentElement
  && waits.get(node.parentElement)?.(node.dataset.blockId ?? '', letters));

/** The texts of each canvas, and whether one that is drawn away is to be put back.
 * @type {WeakMap<Element, Map<Element, () => boolean>>} */
const texts = new WeakMap();
/** @param {Element | null} canvas @param {Element} box @param {() => boolean} back whether it is to be put back */
export function followsBack(canvas, box, back) {
  if (!canvas) return;
  comesBack(canvas); // lets go of those that are closed
  texts.set(canvas, (texts.get(canvas) ?? new Map()).set(box, back));
}
/** Whether the page was drawn without a refused text, which is put back in a moment. Until then its
 * block has no text, and one that is opened there would be taken out by it. @param {Element} canvas */
export function comesBack(canvas) {
  const all = texts.get(canvas);
  for (const [box, back] of all ?? []) {
    if (box.isConnected) continue;
    if (back()) return true;
    all?.delete(box);
  }
  return false;
}

/** Whether the words in `box` were refused, and nothing has happened since that is a reason to ask again. Words that
 * only wait for another step are sent as soon as they can be.
 * @param {HTMLTextAreaElement} box @param {Refused} edit @param {number} done */
export const askedOnce = (box, edit, done) =>
  !edit.waits && edit.stays() && edit.refused === box.value && edit.seen === done && edit.on === edit.page?.();
