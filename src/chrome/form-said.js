// What became of the author's words is said in the bar too: the form or field they stood in can be out of sight, or
// gone. Here for the "Edit paragraph" form (paragraph-editor.js); fields-said.js has the panel's fields. An error that
// stands doesn't cover it.
import { putSaid, sayIn } from './said-place.js';

/** A line for it in the bar. @param {HTMLElement} editor @param {() => void} [over] another page is put in
 * @returns {((words: string, short?: string) => void) | null} null for an editor without a bar */
export function wordsLine(editor, over = undefined) {
  const line = editor.ownerDocument.createElement('p');
  line.setAttribute('role', 'status');
  line.setAttribute('data-words', '');
  line.style.margin = '0';
  const say = (/** @type {string} */ words, /** @type {string | undefined} */ short = undefined) => {
    if (words || line.textContent) sayIn(line, words, { short });
  };
  return putSaid(editor, [line], 'answer', { fits: true, empty: () => { say(''); over?.(); } }) ? say : null;
}

/** @type {WeakMap<HTMLElement, NonNullable<ReturnType<typeof wordsLine>>>} */ const lines = new WeakMap();
/** @param {HTMLElement} editor @param {string} [words] none: what was said is over
 * @param {string} [short] for little room */
export function sayForm(editor, words = '', short = undefined) {
  const say = lines.get(editor) ?? (words ? wordsLine(editor) : null);
  if (!say) return;
  lines.set(editor, say);
  say(words, short);
}
