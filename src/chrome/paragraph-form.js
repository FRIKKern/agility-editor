// The "Edit paragraph" form (paragraph-editor.js) before anything is written in it, its caret, and which of the words
// written there are nowhere on the page after Cancel.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { alike, places } from '../canvas/changed-words.js';
import { afterPress, FORM } from '../canvas/open-form.js';
import { completeAddress } from '../core/web-address.js';
import { stepName } from '../model/block-said.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { storedWords } from '../model/word-keys.js';
import { boxText, slice } from '../ops/paragraph-edit.js';
import { createChromeButton } from './button.js';
import { sayCancelled, sayForm } from './fields-said.js';
import { formBoxes } from './paragraph-boxes.js';
import { locked, LOCKED } from './save-lock.js';

export { composing } from './paragraph-boxes.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */

/** With the one sign for a line break that a box for text has. @param {Run[]} [runs] */
const inBox = (runs) => runs?.map((run, i) => ({ ...run, text: boxText(run.text, runs[i - 1]?.text) }));

/** The runs, as the form shows them, and the paragraph as it is stored. Without runs it can't be edited here.
 * `late`: it is filled from a document field, which can get its new value a little after the step is taken.
 * @param {ReturnType<typeof import('./field-flow.js').fieldFlow>} flow @param {any} block */
export function storedIn(flow, block = {}) {
  const name = block.binding?.field;
  const source = name ? flow.valueOf(name) ?? block.binding.fallback ?? ''
    : block.text ?? block.content ?? storedWords(block, 'text').words;
  return { runs: inBox(typeof source === 'string' ? [{ text: source }] : paragraphRuns(source)),
    stored: JSON.stringify([name, source]), late: !!name };
}

/** Makes the chosen paragraph a lead, or an ordinary one again.
 * @param {import('./binding-mount.js').Editor} editor @param {() => any} current the chosen paragraph */
export const leadButton = (editor, current) => createChromeButton(editor.ownerDocument, 'Lead paragraph', () => {
  const block = current();
  if (!block || locked(editor)) return;
  const tone = block.tone === 'lead' ? 'body' : 'lead';
  editor.apply({ op: 'paragraph-content', id: block.id, tone: true, set: { tone } }, 'Changed paragraph style');
}, true);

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

const WORD = /[\p{L}\p{N}\p{M}\p{S}\u200d]+/gu;
const wordsIn = (/** @type {string} */ text) => text.match(WORD) ?? [];

/** The words of `now` that aren't in `was`: each run of them, as it is written. None when only spaces or punctuation
 * are new. @param {string} was @param {string} now @returns {string[]} */
export function written(was, now) {
  const old = wordsIn(was), all = [...now.matchAll(WORD)], words = all.map(([word]) => word);
  if (old.join('') === words.join('')) return [];
  // Deletions alone leave every word in order. No comparison table is needed, even for a short paragraph.
  let kept = 0;
  for (const word of old) if (word === words[kept]) kept++;
  if (kept === words.length) return [];
  return places(old, words).filter(([, , c, d]) => c < d)
    .map(([, , c, d]) => now.slice(all[c].index, all[d - 1].index + all[d - 1][0].length));
}

/** Those of `runs` that stand nowhere on the page. @param {Element} canvas @param {string[]} runs */
export function notOn(canvas, runs) {
  const spaced = (/** @type {string} */ text) => ` ${wordsIn(text).join(' ')} `;
  const page = [...canvas.querySelectorAll('[data-block-id] *')].filter((node) => !node.closest('ui-button')
    && !node.closest(FORM) // what it says is not on the page, and its words are, in the paragraph above it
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
  sayForm(editor, `${stepName(block, editor.values, fields)} isn’t applied: ${why}`, `Not applied: ${why}`,
    why === LOCKED);

/** The letters in italics or a link, for each kind of it. @param {Run[]} runs @returns {Record<string, string>} */
function lettersOf(runs) {
  /** @type {Record<string, string>} */ const all = {};
  for (const { text, italic, href } of runs) {
    const kind = JSON.stringify([!!italic, href]);
    if (italic || href) all[kind] = (all[kind] ?? '') + wordsIn(text).join('');
  }
  return all;
}

/** Whether some of the letters in italics or a link went. Others may have come between them.
 * @param {Run[]} was @param {Run[]} now */
function lessMarked(was, now) {
  const there = lettersOf(now);
  return Object.entries(lettersOf(was)).some(([kind, letters]) => {
    let at = 0;
    for (const each of (there[kind] ?? '').split('')) if (each === letters[at]) at++;
    return at < letters.length;
  });
}

const lettersIn = (/** @type {Run[]} */ runs) => wordsIn(runs.map(({ text }) => text).join('')).join('');

/** The marks in the form as they are without what the author wrote, in one place, among the words of `from`. null: it
 * isn't certain where that is, as when the same letters stand beside it, or the author has marked some of it.
 * @param {Run[]} from @param {string} words @param {Run[]} typed @param {Run[]} runs */
function withoutNew(from, words, typed, runs) {
  const was = from.map(({ text }) => text).join(''), { head, tail } = alike(was, words), end = words.length - tail;
  const [plain, marked] = [typed, runs].map((all) => marksOf(slice(all, head, end)));
  if (head + tail < was.length || (head && was[head - 1] === words[end - 1]) || plain !== marked) return null;
  return marksOf([...slice(runs, 0, head), ...slice(runs, end, words.length)]);
}

/** What the author did in the form. `began`: the words the author began from, and `from` the same, formatted. `words`:
 * those in the form, and `runs` the same, formatted. `typed`: `runs` as they were without Italic and Apply link: so
 * what differs is the author's, whoever else changed the page
 * @typedef {{ began: string, words: string, from: Run[], typed: Run[], runs: Run[] }} Edit */

/** Whether the author's own change to italics or links is gone from the page. @param {Edit} edit
 * @param {() => Run[]} stored */
function marksGone({ words, from, typed, runs }, stored) {
  const mine = marksOf(runs), rest = withoutNew(from, words, typed, runs);
  if (mine === marksOf(typed) && !lessMarked(from, typed)) return false;
  // Somebody else can have made the same change. When that isn't certain, it is said: once too often loses nothing.
  const page = stored(), letters = lettersIn(page), marks = marksOf(page);
  return !(letters === lettersIn(runs) && marks === mine) && !(letters === lettersIn(from) && marks === rest);
}

/** What Cancel takes with it. @param {HTMLElement} editor @param {string} id of the paragraph
 * @param {Edit[]} edits the last is what the form holds; those before it had gone in as steps of their own
 * @param {() => Run[]} stored those in the page
 * @param {string} [address] that Apply link hasn't used. It isn't gone while a link in the page has it.
 * @returns {() => void} says it in the bar, once the form is closed: the new words and the address, for as long as they
 * are gone. If there are none, or an address is named, it says too that an edit is gone when the author's own change to
 * italics or links is. So it does of an address that is data (too long to name) */
export function dropped(editor, id, edits, stored, address = '') {
  const canvas = editor.querySelector('[data-slot="agility-canvas"]') ?? editor;
  const lost = [...new Set(edits.flatMap(({ began, words }) => written(began, words)))];
  const url = completeAddress('href', address), name = /^data:/i.test(address) ? '' : address;
  const unlinked = () => address && !stored().some(({ href }) => href === url);
  const marks = () => edits.some((edit) => marksGone(edit, stored)) ? '' : null;
  const left = (/** @type {boolean} */ beside) => {
    const named = unlinked() && name;
    if (beside) return named ? marks() : null;
    return [...notOn(canvas, lost), named].filter(Boolean).join(' … ') || (unlinked() ? '' : marks());
  };
  return () => { for (const beside of [false, true]) sayCancelled(editor, () => left(beside), address, id); };
}

/** @param {Document} doc @param {string} label of the box for the words @param {boolean} rich */
export function formParts(doc, label, rich) {
  const form = doc.createElement('div');
  form.setAttribute('role', 'group');
  form.setAttribute('aria-label', 'Edit paragraph');
  form.style.cssText = 'display:grid;gap:.35rem;min-width:0;position:relative;z-index:1';
  const { input, link } = formBoxes(doc, label);
  form.append(/** @type {HTMLElement} */ (input.parentElement));
  form.addEventListener('pointerdown', (event) => event.stopPropagation());
  const note = doc.createElement('span');
  note.setAttribute('role', 'status');
  if (rich) note.style.cssText = 'min-height:1lh;min-width:0'; // One line for marks. Warnings can wrap.
  const button = (/** @type {string} */ name, /** @type {() => void} */ action) => {
    const item = createChromeButton(doc, name, action, true);
    item.setDisabled(false);
    return item.host;
  };
  return { form, input, link, note, button };
}

/** @param {HTMLElement} form @param {() => void} escape @param {() => void} finish */
export const formKeys = (form, escape, finish) => form.addEventListener('keydown', (event) => {
  const typing = event.isComposing || event.keyCode === 229;
  // Let terminal-trip.js apply the form or explain why the author must stay.
  if (event.key === 'F8' && event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey &&
    !typing && !event.repeat && !event.defaultPrevented) return;
  event.stopPropagation();
  if (typing) return; // the key is the letter's
  if (event.key === 'Escape') escape();
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') finish();
});

/** Apply paragraph. Newer words in the panel's field wait for the end of the same press (block-inspector-press.js), and
 * go in first. Were the form's refused then, they don't go over the newer ones until the author presses again.
 * @param {Element} canvas @param {import('../canvas/open-form.js').Form} held @param {() => void} finish */
export const applies = (canvas, held, finish) => () => {
  const { passed } = held;
  const run = () => {
    if (held.passed) return;
    held.passed = passed;
    finish();
  };
  held.passed = '';
  if (!held.older || !afterPress(canvas, run)) run();
};
