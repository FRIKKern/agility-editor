// The question before a block takes a field that already holds something else: the author hears what each answer does
// to the words on the page before either set goes.
import { shortLabel, withoutStop } from '../model/short-label.js';
import { createChromeButton } from './button.js';

const said = (/** @type {string} */ words) => `“${withoutStop(shortLabel(words))}”`;

/** @param {string} title the field's title @param {string} theirs the field's words @param {string} own the block's */
export function choiceWords(title, theirs, own) {
  if (!theirs || !own) return `“${title}” already has content. Overwriting changes every block using it.`;
  return `“${title}” already says ${said(theirs)}. Keep it, and this block shows that instead of ${said(own)}. `
    + `Overwrite it, and every block filled from “${title}” shows ${said(own)}.`;
}

/** @param {Document} doc @param {() => boolean} locked @param {() => void} after focus once an answer is given */
export function createFieldChoice(doc, locked, after) {
  const node = doc.createElement('div');
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', 'Existing field content');
  return {
    node,
    clear() { node.replaceChildren(); },
    /** @param {string} words @param {(overwrite: boolean) => void} apply */
    ask(words, apply) {
      const prompt = doc.createElement('p');
      prompt.textContent = words;
      node.replaceChildren(prompt);
      for (const [label, value] of /** @type {[string, boolean | null][]} */ ([['Keep existing value', false],
        ['Overwrite with this block', true], ['Cancel', null]])) {
        const option = createChromeButton(doc, label, () => {
          node.replaceChildren();
          if (value !== null && !locked()) apply(value);
          after();
        }, true);
        option.setDisabled(false);
        node.append(option.host);
      }
      /** @type {HTMLElement | null} */ (node.querySelector('span'))?.focus();
    },
  };
}
