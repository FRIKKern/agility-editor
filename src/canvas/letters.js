// An app that keeps the words itself hears each change of an open text as `bp-agility:text` (docs/SEAMS.md, seam 4),
// before any of it is in the page. A letter that is being composed is told once it is finished: half a letter is no
// word of the author's. Only the open text and its own block are read, never the page.
import { COMPOSING } from './composing.js';
import { editOf } from './kept-text.js';
import { afterPress, formIn } from './open-form.js';
import { textField } from './text-host.js';

/** @typedef {HTMLElement & { emit?: (name: string, detail: object) => void }} Editor */
/** `id`: the block. null: a new paragraph with no block yet, which comes `after` that one. `content`: the same words
 * with italics and links, from "Edit paragraph".
 * @typedef {{ id: string | null, field: string, text: string, after?: string, content?: unknown }} Said */

/** What stands in a text that is open on the canvas now, or nothing. @param {Editor} editor @param {Element} at
 * @returns {Said | undefined} */
function onCanvas(editor, at) {
  const edit = editOf(at), held = formIn(editor);
  if (!edit) {
    if (!held?.value || !held.form.contains(at)) return undefined;
    const { value: text } = /** @type {HTMLTextAreaElement} */ (held.form.querySelector('textarea'));
    return { id: held.id, field: 'text', text, content: held.value() };
  }
  const { value: text } = /** @type {HTMLTextAreaElement} */ (at);
  const own = /** @type {HTMLElement} */ (at.closest('[data-slot="agility-block"]'))?.dataset.blockId ?? '';
  if (edit.continuation) return { id: null, after: edit.below?.() ?? own, field: 'text', text };
  const page = /** @type {import('../model/types.js').Section | null} */ (edit.page?.() ?? null);
  const field = textField(page?.blocks.find(({ id }) => id === own));
  return field ? { id: own, field, text } : undefined;
}

/** Tells `editor`'s app. @param {Editor} editor */
export function tellLetters(editor) {
  /** What each text or form was last told to hold. @type {WeakMap<object, string>} */ const last = new WeakMap();
  const tell = (/** @type {Element} */ at) => {
    const now = at.isConnected && !at.hasAttribute(COMPOSING) ? onCanvas(editor, at) : undefined;
    if (!now) return;
    const form = formIn(editor)?.form, key = form?.contains(at) ? form : at, words = JSON.stringify(now);
    if (last.get(key) === words) return;
    last.set(key, words);
    editor.emit?.('text', JSON.parse(words));
  };
  const target = (/** @type {Event} */ ev) => /** @type {Element} */ (ev.composedPath?.()[0] ?? ev.target);
  // The address in "Edit paragraph" is no change of the words until Apply link.
  const isWords = (/** @type {Element} */ at) => at.localName === 'textarea';
  editor.addEventListener('input', (ev) => {
    const at = target(ev);
    if (!(/** @type {InputEvent} */ (ev).isComposing) && isWords(at)) tell(at);
  });
  // After the last `input`, which some browsers send after this.
  editor.addEventListener('compositionend', (ev) => {
    const at = target(ev);
    if (isWords(at)) setTimeout(() => tell(at));
  });
  // Italic and Apply link change the words' marks without a letter.
  // Removing a mark can take the form back to its starting words. Count what it held just before this click.
  const hadWords = new WeakSet();
  editor.addEventListener('click', (ev) => {
    const held = formIn(editor);
    if (held?.form.contains(target(ev)) && held.words()[0]) hadWords.add(ev);
  }, true);
  editor.addEventListener('click', (ev) => {
    const at = target(ev), held = formIn(editor);
    if (!held?.form.contains(at)) return;
    // Queue behind the panel's newer words and the mark. The panel's words alone are already in the page.
    const canvas = held.form.closest('[data-slot="agility-canvas"]');
    if (held.older && held.waits?.() && canvas && afterPress(canvas, () => {
      if (at.isConnected && held.words()[0]) tell(at);
    })) return;
    if (held.words()[0] || hadWords.has(ev)) tell(at);
  });
}
