// A box that is open: a text, the "Edit paragraph" form or an app's own editor on the canvas, or the panel field the
// author is in. Only the author closes it (docs/TEXT-OWNER.md, rule 3). So a change that comes by itself, such as a
// window that changes size, waits until the box is closed. A change the author asks for has the form's words put in
// the page first. An open text needs no such call: it does that itself when it loses focus, and when the canvas is
// drawn anew. So does a panel field.

export const FORM = '[aria-label="Edit paragraph"][role=group]';
/** The same of what a key passes on its way, which may be a document or a window. @param {any} node */
export const isForm = (node) => node.getAttribute?.('role') === 'group'
  && node.getAttribute('aria-label') === 'Edit paragraph';
const UNSAVED = 'data-agility-unsaved'; // the mark of an app's own (../element/open-words.js)
const BOX = `[data-slot=agility-text], ${FORM}, [${UNSAVED}]`;
const PANEL = '[data-slot=agility-block-inspector]', FIELD = `${PANEL} :is(input, textarea)`;
/** Where words are written that aren't in the page yet. */
export const WRITING = `[data-slot=agility-text], ${FORM}, ${FIELD}`;
const isOpen = (/** @type {Element} */ editor) => Boolean(editor.querySelector(BOX)
  || editor.ownerDocument.activeElement?.closest?.(FIELD));
/** @type {WeakMap<Element, Set<() => void>>} */ const waiting = new WeakMap();
/** @type {WeakMap<Element, Set<() => boolean>>} */ const gates = new WeakMap();

/** How often it is looked for whether the box is closed, in ms. */
const LOOK = 100;

/** Makes the change now, or once no box is open in the editor. The same change waits only once. It looks at the page
 * itself: a field that is drawn away tells nobody that it lost the focus. An editor that is taken down lets go.
 * @param {Element} editor @param {() => void} change @returns {boolean} whether it was made */
export function whenClosed(editor, change) {
  const win = editor.ownerDocument?.defaultView;
  if (!win?.setInterval || !isOpen(editor)) {
    change();
    return true;
  }
  const others = waiting.get(editor);
  if (others) {
    others.add(change);
    return false;
  }
  const changes = new Set([change]);
  waiting.set(editor, changes);
  const timer = win.setInterval(() => {
    if (editor.isConnected && isOpen(editor)) return;
    win.clearInterval(timer);
    waiting.delete(editor);
    if (editor.isConnected) for (const each of changes) each();
  }, LOOK);
  return false;
}

/** What must be in the page before something the author asks for. `gate` puts it there and returns true. When it
 * can't, it says why, takes the caret and returns false. @param {Element} editor @param {() => boolean} gate */
export function askFirst(editor, gate) {
  const all = gates.get(editor) ?? new Set();
  gates.set(editor, all.add(gate));
  return () => { all.delete(gate); };
}

/** Puts the words of an open form in the page, before something the author asks for. False when they can't be, or a
 * panel field's can't: then nothing else is to happen. @param {Element} editor */
export const applyOpen = (editor) => [...gates.get(editor) ?? []].every((gate) => gate());
