// The words of the "Edit paragraph" form (paragraph-editor.js) on the canvas, before they are in the page.
import { textIn } from '../canvas/open-form.js';
import { buildProse } from '../canvas/prose.js';
import { storedWords } from '../model/word-keys.js';

/** @param {HTMLElement} editor @returns {(id: string) => Element | undefined} the block with that id, on the canvas */
export const nodeIn = (editor) => (id) => [...editor.querySelectorAll('[data-block-id]')]
  .find((node) => node.getAttribute('data-block-id') === id);

/** Shows each paragraph with the same words, the form's own or one that is filled from the same field, as `look` gives
 * it, but never over an open text.
 * @param {import('./binding-mount.js').Editor} editor
 * @param {ReturnType<typeof import('./field-flow.js').fieldFlow>} flow @param {(id: string) => Element | undefined} at
 * @param {{ id: string, binding?: { field?: string } }} block @param {(block: any) => any} look */
export function showWords(editor, flow, at, { id, binding }, look) {
  for (const each of editor.section?.blocks ?? []) {
    const same = each.id === id || (binding?.field && each.binding?.field === binding.field);
    const p = same && flow.prose(each) && at(each.id)?.querySelector('p');
    if (!p || textIn(p)) continue;
    // Cancel looks for the author's words on the canvas just after the form closes.
    const shown = look(each);
    const source = shown.title && !shown.binding ? storedWords(shown, 'text') : null;
    const fallback = source?.key === 'title' ? source.words ?? '' : '';
    p.replaceChildren(...buildProse(editor.ownerDocument, shown, fallback).childNodes);
  }
}
