// The boxes of the "Edit paragraph" form (paragraph-editor.js), before anything is written in them, and their caret.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { alike } from '../canvas/changed-words.js';
import { COMPOSING, markComposing } from '../canvas/composing.js';

export const composing = (/** @type {Element} */ form) => form.querySelector(`[${COMPOSING}]`);

/** What the form says when its paragraph is another than the one its words were written on. */
export const PASSED = 'The paragraph has changed. Applying this puts these words in its place.';

export const KEPT = 'The words are still here.';

/** `draw` takes the form off the page and puts it back. What had the caret in it has it again: else the next letters go
 * nowhere, and Delete takes the paragraph. @param {Element} form @param {() => void} draw */
export function keepCaret(form, draw) {
  const at = /** @type {HTMLElement | null} */ (deepActiveElement(form)), had = form.contains(at);
  draw();
  if (had) at?.focus({ preventScroll: true });
}

/** Where the caret or the marked words are in `box`. Newer words may come in it: a place in what both begin or end with
 * is there still, else it is as many letters in. @param {HTMLTextAreaElement} box @returns {() => void} marks them */
export function keepPlace(box) {
  const { value: was, selectionStart, selectionEnd } = box;
  return () => {
    const now = box.value, { head, tail } = alike(was, now);
    const [from, to] = [selectionStart, selectionEnd].map((at) =>
      at > head && was.length - at <= tail ? now.length - was.length + at : Math.min(at, now.length));
    box.setSelectionRange(from, to);
  };
}

/** @param {Document} doc @param {string} label of the box for the words */
export function formParts(doc, label) {
  const form = doc.createElement('div');
  form.setAttribute('role', 'group');
  form.setAttribute('aria-label', 'Edit paragraph');
  form.style.cssText = 'display:grid;gap:.35rem;min-width:0;position:relative;z-index:1';
  const markup = '<ui-textarea aria-label="Paragraph text"><textarea data-slot="textarea"></textarea></ui-textarea>'
    + '<ui-input aria-label="Link URL"><input data-slot="input" type="url"></ui-input>';
  const parts = doc.importNode(new DOMParser().parseFromString(markup, 'text/html').body, true);
  const input = parts.querySelector('textarea'), link = parts.querySelector('input');
  input.setAttribute('aria-label', label);
  input.style.cssText = 'font:inherit;width:100%;box-sizing:border-box;min-height:5em';
  link.type = 'url';
  link.placeholder = 'https://…';
  link.setAttribute('aria-label', 'Link URL');
  link.style.minWidth = '0';
  for (const box of [input, link]) markComposing(box);
  const note = doc.createElement('span');
  note.setAttribute('role', 'status');
  return { form, input, link, note };
}
