// The boxes of the "Edit paragraph" form (paragraph-editor.js), before anything is written in them, their caret, and
// which of the words written there are nowhere on the page after Cancel.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { alike } from '../canvas/changed-words.js';
import { COMPOSING, markComposing } from '../canvas/composing.js';
import { stepName } from '../model/block-said.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { createChromeButton } from './button.js';
import { sayForm } from './fields-said.js';
import { locked } from './save-lock.js';

/** The runs, and the paragraph as it is stored. Without runs it can't be edited here.
 * @param {ReturnType<typeof import('./field-flow.js').fieldFlow>} flow @param {any} block */
export function storedIn(flow, block = {}) {
  const name = block.binding?.field;
  const source = name ? flow.valueOf(name) ?? block.binding.fallback ?? '' : block.text ?? block.content ?? '';
  return { runs: typeof source === 'string' ? [{ text: source }] : paragraphRuns(source),
    stored: JSON.stringify([name, source]) };
}

/** Makes the chosen paragraph a lead, or an ordinary one again.
 * @param {import('./binding-mount.js').Editor} editor @param {() => any} current the chosen paragraph */
export const leadButton = (editor, current) => createChromeButton(editor.ownerDocument, 'Lead paragraph', () => {
  const block = current();
  if (!block || locked(editor)) return;
  const tone = block.tone === 'lead' ? 'body' : 'lead';
  editor.apply({ op: 'paragraph-content', id: block.id, tone: true, set: { tone } }, 'Changed paragraph style');
}, true);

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

const WORD = /[\p{L}\p{N}\p{M}\p{S}\u200d]+/gu;
const wordsIn = (/** @type {string} */ text) => text.match(WORD) ?? [];

/** The words of `now` that aren't in `was`: each run of them, as it is written. None when only spaces or punctuation
 * are new. @param {string} was @param {string} now @returns {string[]} */
export function written(was, now) {
  const old = wordsIn(was), all = [...now.matchAll(WORD)], last = all.length;
  if (old.join('') === wordsIn(now).join('')) return [];
  // How many words the rest of the two, from here on, have in common.
  const same = Array.from({ length: old.length + 1 }, () => new Uint16Array(last + 1));
  for (let i = old.length - 1; i >= 0; i--) for (let j = last - 1; j >= 0; j--)
    same[i][j] = old[i] === all[j][0] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  /** @type {string[]} */ const runs = [];
  let i = 0, from = -1;
  for (let j = 0; j <= last; j++) {
    while (i < old.length && old[i] !== all[j]?.[0] && same[i + 1][j] >= same[i][j]) i++;
    const kept = j === last || old[i] === all[j][0];
    if (kept && from >= 0) runs.push(now.slice(all[from].index, all[j - 1].index + all[j - 1][0].length));
    if (kept) [i, from] = [i + 1, -1];
    else if (from < 0) from = j;
  }
  return runs;
}

/** Those of `runs` that stand nowhere on the page. @param {Element} canvas @param {string[]} runs */
export function notOn(canvas, runs) {
  const spaced = (/** @type {string} */ text) => ` ${wordsIn(text).join(' ')} `;
  const page = [...canvas.querySelectorAll('[data-block-id] *')].filter((node) => !node.closest('ui-button')
    && (node.localName === 'p' || [...node.childNodes].some((each) => each.nodeType === 3)))
    .map((node) => spaced(node.textContent));
  return runs.filter((run) => !page.some((text) => text.includes(spaced(run))));
}

/** Where the italics and links are, whatever stands between the words: which of the places with the same words it is.
 * Such places can overlap, as in “ha ha ha”.
 * @param {import('../model/paragraph-runs.js').Run[]} runs */
export function marksOf(runs) {
  let before = '';
  return JSON.stringify(paragraphRuns(portableParagraph(runs)).flatMap(({ text, italic, href }) => {
    const own = wordsIn(text).join(''), all = before + own;
    let nth = 0;
    for (let at = all.indexOf(own); at < before.length; at = all.indexOf(own, at + 1)) nth++;
    before = all;
    return italic || href ? [[own, nth, italic, href]] : [];
  }));
}

/** @param {any} editor @param {any} block @param {import('../model/doc-fields.js').DocField[]} fields
 * @param {string} why */
export const sayNotApplied = (editor, block, fields, why) =>
  sayForm(editor, `${stepName(block, editor.values, fields)} isn’t applied: ${why}`, `Not applied: ${why}`);

/** What Cancel takes with it. @param {Element} canvas @param {string} began the words the author began from
 * @param {string} words those in the form @param {import('../model/paragraph-runs.js').Run[]} runs the same, formatted
 * @param {() => import('../model/paragraph-runs.js').Run[]} stored those in the page
 * @returns {() => string | null} the new words that are gone still; '': only italics or links are; null: nothing is */
export function dropped(canvas, began, words, runs, stored) {
  const lost = written(began, words), mine = marksOf(runs);
  const same = () => mine === marksOf(stored()), marked = !same();
  return () => notOn(canvas, lost).join(' … ') || (marked && !same() ? '' : null);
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
