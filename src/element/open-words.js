// Words in an editor that is still open on the page aren't in the document yet, so a save doesn't take them.
//
// An editor takes part with one attribute on its own element: data-agility-unsaved="true" while it holds changes that
// aren't in the document, "false" while it doesn't. It sets "false" when it opens and keeps the attribute until it
// closes. Taken off the page, it no longer counts. Nothing else about it matters: no event, value or title.
// The canvas text box and the paragraph form are asked themselves.

import { FORM, formHolds } from '../canvas/open-form.js';
import { textHolds } from '../canvas/marked-words.js';
import { flushText } from '../canvas/text-edit.js';
import { panelFields } from '../chrome/binding-kept.js';
import { FIELD_FIRST, NUMBERS_FIRST, NUMBERS_WRONG } from '../chrome/publish-first.js';

export const UNSAVED = 'data-agility-unsaved';
/** The numbers typed under Layout that aren't in the page, valid or not. Layout marks them itself
 * (../chrome/place-inspector.js), a moment after the key. */
export const NUMBERS = '[data-slot=agility-place-disclosure] ui-field[data-changed]';
/** Layout's fields with something wrong in them, marked in the same moment. */
const WRONG = '[data-slot=agility-place-disclosure] ui-field[invalid]';
/** A new field in Details whose name or title is begun, and that isn't added (../chrome/binding-kept.js marks it). */
export const NEW_FIELD = 'data-new-field';
const BOX = '[data-slot=agility-text]';
const EDITORS = `[${UNSAVED}], ${FORM}, ${BOX}`;

/** Whether an open editor under `root` holds changes, worked out when asked. `onChange` is told when it turns.
 * @param {Element} root @param {() => void} onChange */
export function openWords(root, onChange) {
  let told = false, destroyed = false;

  /** @param {Element} editor */
  function holds(editor) {
    const own = editor.getAttribute(UNSAVED);
    if (own !== null) return own !== 'false';
    if (editor.querySelector(`[${UNSAVED}]`)) return false; // the part inside speaks for it
    return editor.matches(FORM) ? formHolds(editor) : textHolds(editor);
  }
  const changed = () => !destroyed && [...root.querySelectorAll(EDITORS)].some(holds);
  function tell() {
    if (destroyed || changed() === told) return;
    told = !told;
    onChange();
  }

  const observer = new (root.ownerDocument.defaultView.MutationObserver)(tell);
  observer.observe(root, { childList: true, subtree: true, attributes: true,
    attributeFilter: [UNSAVED, 'data-asks', 'data-composing'] });
  root.addEventListener('input', tell, true);
  // The form has taken the letter by the time it comes back up here. Italic and Apply link change it without typing.
  root.addEventListener('input', tell);
  root.addEventListener('click', tell);
  return {
    get changed() { return changed(); },
    /** The text box that is open and what stands in it now, with words of its own or not yet. */
    get text() {
      const box = /** @type {HTMLTextAreaElement | null} */ (root.querySelector(BOX));
      return { box, value: box?.value };
    },
    /** Whether an editor other than the text box holds changes. Ending the box draws the canvas anew, and would take
     * them away. */
    get others() { return [...root.querySelectorAll(EDITORS)].some((each) => !each.matches(BOX) && holds(each)); },
    /** Ends an open text box as when focus leaves it. What it held is in the document a moment later. */
    endText() { flushText(/** @type {HTMLElement} */ (root)); },
    destroy() {
      destroyed = true;
      observer.disconnect();
      root.removeEventListener('input', tell, true);
      root.removeEventListener('input', tell);
      root.removeEventListener('click', tell);
    },
  };
}

/** What to do first about what is typed beside the page and isn't in it, or ''. @param {ParentNode} root */
export const besideFirst = (root) => root.querySelector(NUMBERS) ? NUMBERS_FIRST
  : root.querySelector(`[${NEW_FIELD}]`) ? FIELD_FIRST : '';

/** What an app's author has typed beside the page and not applied: a number under Layout, or a new field. Worked out
 * when asked, until `signal` ends it. A save takes neither. `onChange` is told as one is marked or no longer is: a
 * listener for keys on the page would run before the mark.
 * @param {Element} root @param {Element} layout @param {AbortSignal} signal @param {() => void} onChange
 * @param {() => Element} panel @param {() => string[][][]} numbers */
export function typedBeside(root, layout, signal, onChange, panel, numbers) {
  const marks = new (root.ownerDocument.defaultView.MutationObserver)(onChange);
  marks.observe(layout, { subtree: true, attributes: true, attributeFilter: ['data-changed'] });
  marks.observe(root, { subtree: true, attributes: true, attributeFilter: [NEW_FIELD] });
  signal.addEventListener('abort', () => marks.disconnect(), { once: true });
  const has = (/** @type {string} */ what) => !signal.aborted && Boolean(root.querySelector(what));
  return {
    /** The marks alone stay the same when one word or number takes the place of another. */
    get written() { return JSON.stringify([panelFields.get(panel()).written(), numbers()]); },
    /** What to do first, or ''. */
    get first() { return signal.aborted ? '' : besideFirst(root); },
    /** Whether one of the numbers can't be used, or can't together with the others. */
    get wrong() { return has(NUMBERS) && has(WRONG); },
    /** Whether there is a number, and whether there is a field. */
    get each() { return [has(NUMBERS), has(`[${NEW_FIELD}]`)]; },
  };
}

/** Says `bp-agility:unsaved` once each time one of `now` has turned: by an edit, words in an open editor, a number, a
 * new field, or an answer. Until `signal` ends it. Nothing is unsaved at first. Each of `now` stands for itself:
 * `app.unsaved` is not one of them, as a number keeps it true, and an app that saves by itself must hear of an edit
 * beside the number too.
 * @param {Element} editor @param {AbortSignal} signal @param {() => boolean[]} now
 * @returns {(again?: boolean) => void} `again`: say it also when nothing has turned */
export function tellTurns(editor, signal, now) {
  let told = String(now().map(() => false));
  return (again = false) => {
    if (signal.aborted) return;
    const next = String(now());
    if (next === told && !again) return;
    told = next;
    editor.dispatchEvent(new CustomEvent('bp-agility:unsaved', { bubbles: true }));
  };
}

export const OPEN = 'Finish or cancel the edit that is open first.';
/** Why the page can't be opened again just now, or '' when it can. Asked before it is fetched, and as it comes.
 * @param {ReturnType<typeof openWords>} open @param {ReturnType<typeof typedBeside>} beside
 * @param {{ box: unknown, value: unknown, written: string | false }} start what stood there at the start
 * @param {{ discard: boolean, dirty: boolean, moved: boolean }} page `moved`: it isn't as it was at the start */
export function keepsPage(open, beside, start, { discard, dirty, moved }) {
  if (!discard) {
    if (dirty || open.changed || moved) return 'Save your changes before reopening.';
    // A save doesn't take what is typed beside the page. A number that can't be used can't be applied as it stands.
    return beside.first && `${beside.wrong ? NUMBERS_WRONG : beside.first} Then reopen.`;
  }
  if (moved) return 'The page was changed while it was being opened. It is still here, so try again.';
  // An author who has a text box open may be writing. It isn't closed under their fingers when the page comes.
  const { box, value } = open.text;
  if (box && (box !== start.box || value !== start.value))
    return 'A text was opened or changed while the page was being opened. It is still here, so try again.';
  if (beside.written !== start.written)
    return 'What you typed beside the page changed. Your page is still here, so try again.';
  return open.others ? OPEN : '';
}
