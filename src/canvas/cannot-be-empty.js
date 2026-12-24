// A text that can't be stored without words says so when it is finished, and until something is written in it.
import { toCancel } from './hands.js';

// Prose errors stand below the words. A button's: the canvas alert.
const ERROR = 'display:block;margin:calc(var(--ui-spacing, 0.25rem)*1.5) 0 0;font-size:0.8125rem;font-weight:400;'
  + 'font-style:normal;line-height:1.25;letter-spacing:normal;text-align:start';
let errors = 0;

/** @param {HTMLTextAreaElement} box @param {HTMLElement} host
 * @param {{ label: string, field?: string, say: (text: string) => string }} edit @returns {() => void} says it */
export function cannotBeEmpty(box, host, edit) {
  const doc = box.ownerDocument, { label } = edit, error = doc.createElement('span');
  error.dataset.slot = 'field-error';
  error.id = `${box.dataset.slot}-error-${++errors}`;
  error.dir = 'ltr';
  error.style.cssText = ERROR;
  box.addEventListener('input', () => {
    if (!box.hasAttribute('aria-invalid')) return;
    for (const name of ['aria-invalid', 'aria-errormessage', 'title']) box.removeAttribute(name);
    error.remove();
  });
  return () => {
    const reason = ' cannot be empty', instruction = `${reason}: type words, or ${toCancel(doc)} to cancel.`;
    box.title = label + reason;
    box.setAttribute('aria-invalid', 'true');
    if (edit.field) {
      box.setAttribute('aria-errormessage', edit.say(label + instruction));
      return;
    }
    const name = doc.createElement('bdi'), message = doc.createElement('span');
    name.textContent = label;
    message.textContent = instruction;
    error.replaceChildren(name, message);
    edit.say(label + instruction);
    host.append(error);
    box.setAttribute('aria-errormessage', error.id);
  };
}
