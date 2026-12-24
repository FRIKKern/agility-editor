// The boxes of the "Edit paragraph" form (paragraph-editor.js), before anything is written in them, and which of the
// words written there are nowhere on the page after Cancel.
import { COMPOSING, markComposing } from '../canvas/composing.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';

export const composing = (/** @type {Element} */ form) => form.querySelector(`[${COMPOSING}]`);

/** What the form says when its paragraph is another than the one its words were written on. */
export const PASSED = 'The paragraph has changed. Applying this puts these words in its place.';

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

/** Where the italics and links are, whatever stands between the words.
 * @param {import('../model/paragraph-runs.js').Run[]} runs */
export function marksOf(runs) {
  let before = '';
  return JSON.stringify(paragraphRuns(portableParagraph(runs)).flatMap(({ text, italic, href }) => {
    const own = wordsIn(text).join(''), nth = before.split(own).length;
    before += own;
    return italic || href ? [[own, nth, italic, href]] : [];
  }));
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
