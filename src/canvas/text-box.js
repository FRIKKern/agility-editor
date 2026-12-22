// The one text box of the canvas and the line under it that says what is wrong: how they look and what they are called.

/** @typedef {import('./text-wait.js').Kept} Kept */
/**
 * @typedef {{ multiline: boolean, paragraph?: boolean, continuation?: boolean,
 *   empty?: 'commit' | 'backspace', resume?: () => void,
 *   field?: 'caption' | 'label', title?: boolean, atStart?: boolean, undo?: () => boolean,
 *   label: string, words: string, starter?: boolean, say: (text: string) => string,
 *   current: () => HTMLElement | null, hint: (box: HTMLTextAreaElement) => void,
 *   commit: (value: string, advance?: boolean, tail?: string[], split?: boolean,
 *     late?: boolean) => string | Promise<string>,
 *   wait: (run: () => void) => boolean, tell: (text: string) => void, stays: (asked: boolean) => boolean,
 *   blocked: () => boolean, go: (rest: Kept) => void, reopen: () => void }} TextEdit
 * `words` are the stored words the box opens on, all selected when `starter` (its template's words, which the first
 * keystroke replaces); `commit` returns '' once saved (or nothing changed), else why not (`tail`: paragraphs below,
 * `split`: Enter made them of one, `late`: it opens no other box); `say` announces a message and returns the id of the
 * element that holds it, `tell` shows it too; `wait` takes a blur commit that must wait (a press in progress) and
 * returns false when it may run now. `stays`: a drawing leaves it open (`asked`: while its own step has no answer);
 * `blocked`: nothing can be sent now; `go` opens the next box where the step has led, with what was written meanwhile,
 * and `reopen` this one's block.
 */
// Above the selected block's resize handles, whose 24 px press areas reach into the block (grid.js).
const BOX = 'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;background:none;'
  + 'font:inherit;line-height:inherit;letter-spacing:inherit;text-align:inherit;color:inherit;resize:none;'
  + 'overflow:hidden;field-sizing:content;cursor:text;position:relative;z-index:1;--ui-ring:transparent';
export const SLOT = 'agility-text';
const ERROR = 'display:block;margin:calc(var(--ui-spacing, 0.25rem)*1.5) 0 0;font-size:0.8125rem;font-weight:400;'
  + 'font-style:normal;line-height:1.25;letter-spacing:normal;text-align:start';
let errors = 0;

/** The words a commit would set: one line for a heading, trimmed; '' when blank. */
export function cleanText(/** @type {string} */ value, /** @type {boolean} */ multiline) {
  return (multiline ? value : value.replace(/\s+/g, ' ')).trim();
}

/** Boxes that a drawing is about to take away: the author hasn't left them. */
export const drawnAnew = /** @type {WeakSet<Element>} */ (new WeakSet());
/** What puts those back that stay. Before another text opens, all of them must stand there again.
 * @type {Set<() => void>} */
export const putBacks = new Set();
/** Ends every open text box in `canvas` as a blur would, before a render removes it (focused or not). */
export function flushText(/** @type {HTMLElement} */ canvas) {
  for (const box of canvas.querySelectorAll(`[data-slot="${SLOT}"]`)) {
    drawnAnew.add(box);
    box.dispatchEvent(new Event('blur'));
  }
}

/** @param {Document} doc @param {TextEdit} edit @param {string} value @param {string} hint
 * shown while the box is empty */
export function textBox(doc, { multiline, paragraph, field, label }, value, hint) {
  const box = doc.createElement('textarea');
  box.dataset.slot = SLOT;
  box.dir = 'auto';
  box.value = value;
  if (hint) box.placeholder = hint;
  box.rows = multiline ? 2 : 1;
  box.spellcheck = true;
  box.setAttribute('aria-label', field ? label : `${label} text`);
  const shortcuts = multiline ? 'Meta+Enter Control+Enter Escape' : 'Enter Escape';
  box.setAttribute('aria-keyshortcuts', (paragraph ? 'Enter Shift+Enter ' : '') + shortcuts);
  box.style.cssText = BOX;
  // Prose errors appear below the words. A button keeps its size and uses the canvas alert.
  const error = doc.createElement('span');
  error.dataset.slot = 'field-error';
  error.id = `${SLOT}-error-${++errors}`;
  error.dir = 'ltr';
  error.style.cssText = ERROR;
  return { box, error };
}

/** Says that the box can't be empty. @param {HTMLTextAreaElement} box @param {HTMLElement} error
 * @param {HTMLElement} host @param {TextEdit} edit */
export function refuseEmpty(box, error, host, { field, label, say }) {
  const doc = box.ownerDocument;
  const reason = ' cannot be empty';
  const instruction = `${reason}: type words, or Esc to cancel.`;
  box.title = label + reason;
  box.setAttribute('aria-invalid', 'true');
  if (field) {
    box.setAttribute('aria-errormessage', say(label + instruction));
    return;
  }
  const name = doc.createElement('bdi'), message = doc.createElement('span');
  name.textContent = label;
  message.textContent = instruction;
  error.replaceChildren(name, message);
  say(label + instruction);
  host.append(error);
  box.setAttribute('aria-errormessage', error.id);
}

/** Says that a step was refused, and how to send what is in the box now. @param {HTMLTextAreaElement} box
 * @param {TextEdit} edit @param {string} why */
export function sayRefused(box, { label, empty, field, say }, why) {
  box.title = `${label} not saved: ${why}`;
  const key = !box.value.trim() && empty ? 'Backspace' : field ? 'Enter' : 'Esc';
  say(`${box.title}. The words stay in the box. Press ${key} to retry.`);
}

/** Takes that away again. @param {HTMLTextAreaElement} box @param {HTMLElement} error */
export function clearRefusal(box, error) {
  if (!box.hasAttribute('aria-invalid')) return;
  for (const name of ['aria-invalid', 'aria-errormessage', 'title']) box.removeAttribute(name);
  error.remove();
}
