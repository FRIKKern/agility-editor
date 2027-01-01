// The host locks the page while the author writes on it. The bar says so at once, and that the words are still there,
// as the panel does of words in its fields (../chrome/block-inspector-kept.js), for as long as both are true. It is
// read out once for each lock. A text that was finished meanwhile says it itself (not-saved.js).
import { cleanText } from '../canvas/clean-text.js';
import { editOf } from '../canvas/kept-text.js';
import { marksChanged } from '../canvas/marked-words.js';
import { FORM, formHolds, hasForm } from '../canvas/open-form.js';
import { LOCKED as WHY } from '../canvas/refused-text.js';
import { formToldLock } from '../chrome/form-said.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { locked, LOCKED, LOCKED_SHORT, NO_EDIT, replacing } from '../chrome/save-lock.js';

/** An app that locks the page for a moment only, as while it saves, says nothing, in ms. */
const WAIT = 100, TEXT = '[data-slot="agility-text"]';
/** @type {WeakMap<Element, (on: boolean) => void>} */ const all = new WeakMap();

/** What the author has written on the page that isn't in it, and whether they were told of the lock as it was refused.
 * @param {HTMLElement} canvas @returns {{ words: string[], told: boolean }} */
function written(canvas) {
  /** @type {string[]} */ const words = [];
  for (const box of /** @type {NodeListOf<HTMLTextAreaElement>} */ (canvas.querySelectorAll(TEXT))) {
    const edit = editOf(box);
    if (!edit || (cleanText(box.value, edit.multiline) === cleanText(edit.words, edit.multiline)
      && !marksChanged(box, edit))) continue;
    if (edit.refused === box.value && box.title.endsWith(WHY)) return { words: [], told: true };
    words.push(box.value);
  }
  const form = hasForm(canvas) && canvas.querySelector(FORM);
  if (form && formHolds(form)) for (const box of form.querySelectorAll('textarea, input')) {
    words.push(/** @type {HTMLInputElement} */ (box).value);
  }
  return { words, told: false };
}

/** @param {HTMLElement} editor @param {HTMLElement} canvas @returns {(on: boolean) => void} */
function make(editor, canvas) {
  const doc = editor.ownerDocument, line = doc.createElement('p'), Observer = doc.defaultView?.MutationObserver;
  Object.assign(line.dataset, { slot: 'agility-locked', words: '' });
  // A status, as the bar's other answers. The place reads it out, so it isn't live itself (said-place.js).
  line.setAttribute('role', 'status');
  line.style.margin = '0';
  const say = (/** @type {string} */ text) => {
    if (line.textContent !== text) sayIn(line, text, { short: text === LOCKED ? LOCKED_SHORT : '' });
  };
  putSaid(editor, [line], 'answer', { fits: true, empty: () => say('') });
  /** `told`: nothing more is said of this lock. @type {ReturnType<typeof setTimeout> | undefined} */
  let timer, on = false, told = false;
  const look = () => {
    if (!on || timer) return;
    const now = written(canvas);
    told ||= now.told;
    say(told || formToldLock.has(editor) || !now.words.length ? ''
      : now.words.some((each) => each.trim()) ? LOCKED : NO_EDIT);
    if (line.textContent) line.dataset.quiet = '';
  };
  // A text or the form closes, is drawn again, or is refused, which its title says.
  const watch = Observer && new Observer(look);
  return (now) => {
    if (now === on) return;
    [on, told] = [now, false];
    clearTimeout(timer);
    timer = on ? setTimeout(() => { timer = undefined; look(); }, WAIT) : undefined;
    canvas[on ? 'addEventListener' : 'removeEventListener']('input', look);
    watch?.disconnect();
    if (on) watch?.observe(canvas, { childList: true, subtree: true, attributeFilter: ['title'] });
    else say('');
    delete line.dataset.quiet;
  };
}

/** Says it, or takes it back, as the page is locked or let go. @param {HTMLElement & { readOnly: boolean }} editor */
export function tellLock(editor) {
  const on = locked(editor) && !replacing(editor);
  const canvas = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-canvas"]'));
  if (!on) formToldLock.delete(editor);
  if (on && canvas && !all.has(editor)) all.set(editor, make(editor, canvas));
  all.get(editor)?.(on);
}
