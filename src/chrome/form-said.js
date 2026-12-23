// What became of the words in the "Edit paragraph" form (paragraph-editor.js) is said in the bar too: the form itself
// can be out of sight, or gone. So is what Undo did with words in the panel's fields (block-inspector-row.js). An error
// that stands doesn't cover it.
import { putSaid, sayIn } from './said-place.js';

/** @type {WeakMap<HTMLElement, HTMLElement>} */ const lines = new WeakMap();

/** @param {HTMLElement} editor @param {string} [words] none: what was said is over
 * @param {string} [short] for little room */
export function sayForm(editor, words = '', short = undefined) {
  let line = lines.get(editor);
  if (!line) {
    if (!words) return;
    const said = line = editor.ownerDocument.createElement('p');
    said.setAttribute('role', 'status');
    said.setAttribute('data-words', '');
    said.style.margin = '0';
    if (!putSaid(editor, [said], 'answer', { fits: true, empty: () => sayIn(said, '') })) return;
    lines.set(editor, said);
  }
  if (words || line.textContent) sayIn(line, words, { short });
}
