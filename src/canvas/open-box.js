// A box that is open on the canvas: a text, the "Edit paragraph" form, or an editor of an app's own. Only the author
// closes it (docs/TEXT-OWNER.md, rule 3). So a change that comes by itself, such as a window that changes size, waits
// until the box is closed. A change the author asks for has the form's words put in the page first. An open text needs
// no such call: it does that itself when it loses focus, and when the canvas is drawn anew.

export const FORM = '[aria-label="Edit paragraph"][role=group]';
/** The same of what a key passes on its way, which may be a document or a window. @param {any} node */
export const isForm = (node) => node.getAttribute?.('role') === 'group'
  && node.getAttribute('aria-label') === 'Edit paragraph';
const UNSAVED = 'data-agility-unsaved'; // the mark of an app's own (../element/open-words.js)
const BOX = `[data-slot=agility-text], ${FORM}, [${UNSAVED}]`;
/** @type {WeakMap<Element, Set<() => void>>} */ const waiting = new WeakMap();
/** @type {WeakMap<Element, Set<() => boolean>>} */ const gates = new WeakMap();

/** Makes the change now, or once no box is open in the editor. The same change waits only once.
 * @param {Element} editor @param {() => void} change @returns {boolean} whether it was made */
export function whenClosed(editor, change) {
  const Observer = editor.ownerDocument?.defaultView?.MutationObserver;
  if (!Observer || !editor.querySelector(BOX)) {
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
  // It is told once the step that closed the box is over. By then Enter has opened the next one.
  const watch = new Observer(() => {
    if (editor.querySelector(BOX)) return;
    watch.disconnect();
    waiting.delete(editor);
    for (const each of changes) each();
  });
  watch.observe(editor, { childList: true, subtree: true, attributeFilter: [UNSAVED] });
  return false;
}

/** What must be in the page before something the author asks for. `gate` puts it there and returns true. When it
 * can't, it says why, takes the caret and returns false. @param {Element} editor @param {() => boolean} gate */
export function askFirst(editor, gate) {
  const all = gates.get(editor) ?? new Set();
  gates.set(editor, all.add(gate));
  return () => { all.delete(gate); };
}

/** Puts the words of an open form in the page, before something the author asks for. False when they can't be: then
 * nothing else is to happen. @param {Element} editor */
export const applyOpen = (editor) => [...gates.get(editor) ?? []].every((gate) => gate());
