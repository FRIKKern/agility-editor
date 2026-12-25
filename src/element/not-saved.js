// The words of an open text were refused. They stand in its box only, and the bar says so for as long as it is true,
// wherever the author has gone since. If the box goes with them, it says which words are lost.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { cleanText } from '../canvas/clean-text.js';
import { LOCKED, NEVER, NO, NOT_HERE, onlyLocked, UNSAVED } from '../canvas/refused-text.js';
import { textField } from '../canvas/text-host.js';
import { putSaid, sayIn } from '../chrome/said-place.js';
import { paragraphWords } from '../model/block-words.js';
import { storedWords } from '../model/word-keys.js';
import { keySaid, sayKey, sayLost } from './key-note.js';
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

/** The box went with its words. @param {string} lost @returns {[string, string]} */
export const lostSaid = (lost) => [`Not saved: “${lost}”. The text it was in is gone.`, `Not saved: “${lost}”.`];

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

/** Whether the words that were lost have come into the page: into their own block, or one that didn't have them.
 * @param {TextEdit} edit @param {string} lost @returns {() => boolean} */
function comesBack(edit, lost) {
  const having = () => {
    const { blocks = [] } = /** @type {{ blocks?: import('../model/types.js').Block[] }} */ (edit.page?.() ?? {});
    return blocks.filter((block) => {
      const field = textField(block), words = field ? storedWords(block, field).words : paragraphWords(block);
      return cleanText((words ?? '').replace(/\r\n?/g, '\n'), true) === lost;
    }).map(({ id }) => id);
  };
  const others = having().filter((id) => !edit.ids?.includes(id));
  return () => having().some((id) => !others.includes(id));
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
    const [text, short] = lostSaid(lost), back = comesBack(edit, lost);
    sayLost(canvas, text, { short, now: () => back() ? '' : text });
  };
}
