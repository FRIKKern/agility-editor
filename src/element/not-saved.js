// The words of an open text were refused. They stand in its box only, and the bar says so for as long as it is true,
// wherever the author has gone since. If the box goes with them, it says which words are lost.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { added } from '../canvas/changed-words.js';
import { cleanText } from '../canvas/clean-text.js';
import { LOCKED, NEVER, NO, NOT_HERE, onlyLocked, UNSAVED } from '../canvas/refused-text.js';
import { textField } from '../canvas/text-host.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { blockWords, headingWords, paragraphWords } from '../model/block-words.js';
import { storedWords } from '../model/word-keys.js';
import { keySaid, sayKey, sayLost } from './key-note.js';
import { CLOSED } from './one-click-said.js';
import { noText } from './say-letters.js';

/** @typedef {import('../canvas/text-edit.js').TextEdit} TextEdit */
/** @typedef {{ why: string, words: boolean, how: string }} Refused `words`: whether there are any in the box, `how`: to
 * go on, or '' */
/** What is said on each canvas, of each such text. The last is the newest.
 * @type {WeakMap<HTMLElement, { line: HTMLElement, left: Map<TextEdit, Refused> }>} */
const all = new WeakMap();

/** What the bar says of each reason. It stands after a lock is over, so it says what was so when they were refused.
 * @type {Map<string, string>} */
const WHY = new Map([[NO, ''], [UNSAVED, ''], [NEVER, `: ${NEVER}`], [LOCKED, ': the page was locked'],
  [NOT_HERE, ': it couldn’t be written in here']]);

/** All the words, and few. @param {string} label @param {Refused} refused @returns {[string, string]} */
export function refusedSaid(label, { why, words, how }) {
  // Quotes of its own would keep the name from being cut to the room there is (../chrome/said-fit.js).
  const name = `“${label.replace(/\s+/g, ' ').replace(/“/g, '‘').replace(/”/g, '’')}” not saved`;
  const next = how.replace(/^(Press \w+) /, '$1 in the text ');
  const text = [`${name}${WHY.get(why)}.`, words && 'The words stay in the box.', next].filter(Boolean).join(' ');
  return [text, `${name}. ${next.replace('the text, then outside it', 'it, then out')}`.trim()];
}

/** The box went with its words. @param {string} lost @param {string} [why] @returns {[string, string]} */
export const lostSaid = (lost, why = 'The text it was in is gone.') => [`Not saved: “${lost}”. ${why}`,
  `Not saved: “${lost}”.`];

/** @param {HTMLElement} canvas */
function lineOf(canvas) {
  const found = all.get(canvas);
  if (found) return found;
  const line = canvas.ownerDocument.createElement('p'), left = new Map();
  Object.assign(line.dataset, { slot: 'agility-not-saved', quiet: '' }); // the canvas alert has read it out
  line.style.margin = '0';
  putSaid(canvas.parentElement, [line], 'unsaved', { fits: true, empty() { left.clear(); sayIn(line, ''); } });
  all.set(canvas, { line, left });
  return { line, left };
}

/** The blocks of the page as it is now. @param {TextEdit} edit @returns {import('../model/types.js').Block[]} */
const blocksOf = (edit) => /** @type {any} */ (edit.page?.())?.blocks ?? [];
/** The block that has the id of the text, whatever it is now. The other ids are of paragraphs below it.
 * @param {TextEdit} edit */
const blockOf = (edit) => blocksOf(edit).find(({ id }) => !!id && id === edit.ids?.[0]);
/** The words of a block, as a text box has them. Also those that no box opens on: a callout's, and words with marks.
 * @param {import('../model/types.js').Block} block */
function wordsOf(block) {
  const field = textField(block);
  /** A heading can hold a number. @type {unknown} */
  const words = field ? storedWords(block, field).words
    : block.type === 'heading' || typeof block.heading === 'string' ? headingWords(block)
      : blockWords(block)?.text ?? paragraphWords(block);
  return typeof words === 'string' ? cleanText(words.replace(/\r\n?/g, '\n'), true) : '';
}

/** Whether the words that were lost have come into the page: into their own block, or one that didn't have them.
 * @param {TextEdit} edit @param {string} lost @returns {() => boolean} */
function comesBack(edit, lost) {
  const having = () => blocksOf(edit).filter((block) => wordsOf(block) === lost).map(({ id }) => id);
  const others = having().filter((id) => !edit.ids?.includes(id));
  return () => having().some((id) => !others.includes(id));
}

/** Whether the page can have the text still, also when the app has put in another page. A block with its id can be the
 * text turned into another kind, or with other words, and nobody can tell. Only a picture without a caption, where the
 * text was in no picture, surely hasn't got it. @param {TextEdit} edit */
function isThere(edit) {
  const at = blockOf(edit);
  return !!at && (at.type === edit.type || at.binding != null || textField(at) !== 'caption' || !!wordsOf(at));
}

/** The words of the text that aren't lost: what the page has of it, or gets back with Undo. In another page without the
 * text, and in another kind of block with other words, there are none. @param {TextEdit} edit */
function wordsLeft(edit) {
  const at = blockOf(edit);
  if (!at || at.binding != null) return edit.undoes?.() ? edit.words : '';
  const words = wordsOf(at), same = cleanText(words, false) === cleanText(edit.words, false);
  return same || at.type === edit.type ? words : '';
}

/** @param {HTMLElement} canvas @param {TextEdit} edit */
export function tellsNotSaved(canvas, edit) {
  const show = () => {
    const { line, left } = lineOf(canvas), each = [...left];
    // A locked page is no answer, and doesn't cover one.
    const [of, refused] = each.findLast(([, { why }]) => !onlyLocked(why)) ?? each.at(-1) ?? [];
    const [text, short] = of && refused ? refusedSaid(of.label, refused) : [''];
    if (line.textContent !== text) sayIn(line, text, { short });
  };
  edit.unsaved = (why, words, how) => {
    if (!WHY.has(why)) return;
    const { left } = lineOf(canvas), was = left.get(edit);
    if (was && onlyLocked(why)) return;
    if (was?.why !== why || was.words !== words || was.how !== how) left.delete(edit); // said again, it is no newer
    left.set(edit, { why, words, how });
    // That a key saves the text is not so.
    const at = deepActiveElement(canvas), hint = at?.getAttribute('aria-description');
    if (hint && hint === keySaid(canvas) && edit.current()?.contains(at)) sayKey(canvas, '');
    show();
  };
  // Sent again, they would take the place of somebody else's: the bar gives no such advice.
  edit.changed = () => {
    const was = all.get(canvas)?.left.get(edit);
    if (was) was.how = '';
    if (was) show();
  };
  edit.shut = (lost) => {
    if (all.get(canvas)?.left.delete(edit)) show();
    if (!lost) return;
    noText(canvas); // and no key of the author's closed it: each letter after it is named
    const words = added(wordsLeft(edit), lost, -1, true) || lost, back = comesBack(edit, lost);
    const said = () => lostSaid(words, isThere(edit) ? CLOSED : undefined), [text, short] = said();
    sayLost(canvas, text, { short, now: () => back() ? '' : said()[0] });
  };
}
