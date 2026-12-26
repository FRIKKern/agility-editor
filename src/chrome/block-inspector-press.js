// Words in the panel's fields and a press on the canvas. The words go in the page when the author turns to another
// block, and the page is then drawn again. Under a press that takes the pressed block away: the browser sends no
// click, the text the author pressed doesn't open, and no drag begins. So they wait until the press is over, as an open
// text or form does, and go in before the pressed text opens. Somebody else's step waits too, and goes in before them.
// Is it for the very words the author wrote, theirs go first: the server refuses them then, and the author is told, as
// ever. When "Edit paragraph" is open on the same block, and the field was changed after it, they go in before the form
// is finished, and take its words in first (words-gone.js).
import { afterPress, formOf, textIn } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';

/** `held`: words wait in its fields, which stay with their block till then. `page`: which page is open, another number
 * once it is replaced. The words of the one before don't touch it. `clash`: whether a step changes what waits.
 * `block`: the one it shows.
 * @typedef {{ held: boolean, block: () => string, page: () => unknown, show: (chosen?: boolean) => boolean,
 *   clash: (patch: Patch) => boolean }} Panel */
/** @typedef {{ id: string, set: Record<string, unknown> }} Patch */
/** @type {WeakMap<Document, Panel>} */ const panels = new WeakMap();
/** The pages where another block was chosen under the press that is ending. @type {WeakSet<Document>} */
const turned = new WeakSet();

/** @param {Document} doc @param {() => void} run */
function waits(doc, run) {
  const canvas = doc.querySelector('[data-slot="agility-canvas"]');
  const newer = formOf(canvas, panels.get(doc)?.block() ?? '')?.older;
  return !!canvas && afterPress(canvas, run, newer ? 'text' : 'words');
}

/** Puts a field in the page, once no press is on the canvas. When the press chose another block, the fields are that
 * block's by then, and their words have gone in already. @param {Document} doc @param {() => void} run */
export function pressOver(doc, run) {
  const panel = panels.get(doc), page = panel?.page();
  const waiting = waits(doc, () => {
    if (panel) panel.held = false;
    if (turned.has(doc)) return;
    if (panel?.page() === page) run();
    panel?.show(); // what came meanwhile
  });
  if (!waiting) run();
  else if (panel) panel.held = true;
}

/** Whether a step somebody else took is for the very words that wait in the panel. @param {Document} doc
 * @param {Patch} patch */
export const wordsMeet = (doc, patch) => Boolean(panels.get(doc)?.clash(patch));

/** A block's own words can stand in any of these. */
const WORDS = ['text', 'content', 'slots'];
/** @param {Patch['set']} mine @param {Patch['set']} [theirs] none in a step that deletes the block */
const meet = (mine, theirs = {}) => Object.keys(theirs).some((key) => Object.hasOwn(mine, key)
  || (WORDS.includes(key) && WORDS.some((each) => Object.hasOwn(mine, each))));

/** Shows the chosen block in the panel. While words wait there for the end of a press, it stays with its block.
 * @param {import('./standalone-shell.js').ShellEditor} editor
 * @param {{ unfinished: () => unknown, readPatch: () => { set: Patch['set'] }, byHand: () => void }} fields what isn't
 * applied, and who hears of a step the author has taken on the canvas
 * @param {Panel['show']} show @returns {Panel['show']} what the panel follows the editor with */
export function followChoice(editor, { unfinished, readPatch, byHand }, show) {
  const doc = editor.ownerDocument;
  let block = '', shown = /** @type {unknown} */ (undefined);
  /** @type {Panel} */ const panel = { held: false, block: () => block,
    page: () => (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.().page,
    show(chosen) {
      const was = block, page = shown;
      [block, shown] = [editor.selected.join(), panel.page()];
      // Another block can have been chosen while a field waited for the end of the same press.
      return show(chosen || (block !== was && shown === page));
    },
    clash: ({ id, set }) => panel.held && id === block && meet(readPatch().set, set) };
  panels.set(doc, panel);
  // Before the page is drawn with the step. A text the author has finished is still open then.
  (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.()?.follow?.((/** @type {unknown} */ _was,
    /** @type {unknown} */ _now, /** @type {boolean} */ own) => { if (own || textIn(editor)) byHand(); });
  editor.addEventListener('bp-agility:select', () => {
    const page = panel.page();
    const waiting = !!unfinished() && waits(doc, () => {
      panel.held = false;
      turned.add(doc);
      queueMicrotask(() => { turned.delete(doc); });
      panel.show(panel.page() === page);
    });
    panel.held = waiting;
    if (!waiting) panel.show(true);
  });
  return (chosen) => !panel.held && panel.show(chosen);
}
