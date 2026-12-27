// What the binding panel asks before a field's own content is overwritten, and what went wrong.
import { createChromeButton } from './button.js';

/** @param {Document} doc @param {HTMLElement} panel @param {Element} before
 * @param {{ picked: () => string, locked: () => boolean, back: () => void }} now `back`: takes the focus back */
export function fieldQuestion(doc, panel, before, { picked, locked, back }) {
  const choice = doc.createElement('div'), note = doc.createElement('p');
  choice.setAttribute('role', 'group');
  choice.setAttribute('aria-label', 'Existing field content');
  note.setAttribute('role', 'status');
  panel.insertBefore(choice, before);
  panel.append(note);
  /** The field that is asked about. */ let asked = '';
  /** @param {string} title @param {(overwrite: boolean) => void} apply */
  function confirmField(title, apply) {
    const prompt = doc.createElement('p');
    prompt.dataset.slot = 'agility-asks'; // save-again.js waits for it.
    asked = picked();
    prompt.textContent = `“${title}” already has content. Overwriting changes every block using it.`;
    choice.replaceChildren(prompt);
    for (const [label, value] of /** @type {[string, boolean | null][]} */ ([['Keep existing value', false],
      ['Overwrite with this block', true], ['Cancel', null]])) {
      const option = createChromeButton(doc, label, () => {
        choice.replaceChildren();
        if (value !== null && !locked()) apply(value);
        back();
      }, true);
      option.setDisabled(false);
      choice.append(option.host);
    }
    choice.querySelector('span')?.focus();
  }
  return {
    confirmField,
    about: () => asked,
    clear() {
      choice.replaceChildren();
      note.textContent = '';
    },
    /** @param {string} message */
    error(message) { note.textContent = message; },
  };
}
