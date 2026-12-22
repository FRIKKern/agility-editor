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

/** @param {string} title a field of plain words */
export const plainWords = (title) => `“${title}” keeps plain words. This block’s italics, links or separate `
  + 'paragraphs don’t go with them.';
/** @param {string} title a field that has something, or nothing yet, and can't hold what the block shows */
export const cannotHold = (title, empty = true) => empty
  ? `“${title}” can’t hold what this block shows. Readers don’t see the block until the field has something for it.`
  : `“${title}” already has content, and what this block shows can’t go into it.`;

/** Said before a block stops showing formatted words it can't hold by itself. @param {string} title
 * @param {string} own the block's words from before it was filled */
export const loseWords = (title, own) => `This block can’t keep the formatting of “${title}” by itself. `
  + (own ? `It goes back to ${said(own)}. ` : 'It is left without words. ') + `“${title}” keeps its words.`;

const KEEP = /** @type {[string, boolean | null][]} */ ([['Keep existing value', false],
  ['Overwrite with this block', true], ['Cancel', null]]);
export const FILL_ANYWAY = /** @type {[string, boolean | null][]} */ (
  [['Fill anyway', true], ['Cancel', null]]);
export const STOP_ANYWAY = /** @type {[string, boolean | null][]} */ (
  [['Stop filling anyway', true], ['Cancel', null]]);

/** @param {Document} doc @param {() => boolean} locked @param {() => void} after focus once an answer is given */
export function createFieldChoice(doc, locked, after) {
  const node = doc.createElement('div');
  node.setAttribute('role', 'group');
  node.style.cssText = 'display:flex;flex-wrap:wrap;gap:calc(var(--ui-spacing)*2)';
  return {
    node,
    /** Takes the question away; focus that stood in it goes on where an answer would send it. */
    clear() {
      const inside = node.contains(doc.activeElement);
      node.replaceChildren();
      if (inside) after();
    },
    /** @param {string} words @param {(answer: boolean) => void} apply */
    ask(words, apply, answers = KEEP) {
      const prompt = doc.createElement('p');
      prompt.textContent = words;
      prompt.dataset.slot = 'agility-field-question';
      prompt.tabIndex = -1;
      prompt.style.cssText = 'flex:1 0 100%;margin:0';
      node.replaceChildren(prompt);
      node.setAttribute('aria-label', answers === KEEP ? 'Existing field content'
        : 'Before this block changes');
      for (const [label, value] of answers) {
        const option = createChromeButton(doc, label, () => {
          node.replaceChildren();
          if (value !== null && !locked()) apply(value);
          after();
        }, true);
        option.setDisabled(false);
        node.append(option.host);
      }
      // The question takes focus, so it is read before its answers, which come next by Tab. BarkUI makes a new button
      // focusable only a moment later: focus asked of an answer now would stay on the button that was pressed.
      prompt.focus();
    },
  };
}
