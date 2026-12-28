// What became of the author's words is said in the bar too: the form or field they stood in can be out of sight, or
// gone. Here for the "Edit paragraph" form (paragraph-editor.js); fields-said.js has the panel's fields. An error that
// stands doesn't cover it.
import { paragraphRuns } from '../model/paragraph-runs.js';
import { shortOf, withShort } from './said-fit.js';
import { putSaid, sayIn } from './said-place.js';

/** @typedef {import('./said-place.js').Kind} Kind */
/** A line for it in the bar. @param {HTMLElement} editor @param {() => void} [over] another page is put in
 * @param {Kind | (() => Kind)} [kind] @param {() => number} [until] in how many ms that changes by itself
 * @returns {((words: string, short?: string) => void) | null} null for an editor without a bar */
export function wordsLine(editor, over = undefined, kind = 'answer', until = undefined) {
  const line = editor.ownerDocument.createElement('p');
  line.setAttribute('role', 'status');
  line.setAttribute('data-words', '');
  line.style.margin = '0';
  const say = (/** @type {string} */ words, /** @type {string | undefined} */ short = undefined) => {
    if (words || line.textContent) sayIn(line, words, { short });
  };
  return putSaid(editor, [line], kind, { fits: true, until, empty: () => { say(''); over?.(); } }) ? say : null;
}

/** The form has already named the block and explained this lock. @type {WeakSet<Element>} */
export const formToldLock = new WeakSet();

/** @type {WeakMap<HTMLElement, NonNullable<ReturnType<typeof wordsLine>>>} */ const lines = new WeakMap();
/** @param {HTMLElement} editor @param {string} [words] none: what was said is over
 * @param {string} [short] for little room @param {boolean} [lock] whether this reports the lock */
export function sayForm(editor, words = '', short = undefined, lock = false) {
  const say = lines.get(editor) ?? (words ? wordsLine(editor, () => formToldLock.delete(editor)) : null);
  if (!say) return;
  if (lock) formToldLock.add(editor);
  else formToldLock.delete(editor);
  lines.set(editor, say);
  say(words, short);
}

export const REPLACED = withShort(
  'Your words replaced a change made to the paragraph while you were writing. Undo brings that change back.',
  'You replaced a change. Undo brings it back.');
/** What is said when plain words take the place of the form's. @param {unknown} content the form's words */
export function overForm(content) {
  const runs = (paragraphRuns(content) ?? []).filter(({ text }) => text.trim());
  const marks = [runs.some(({ href }) => href) && 'links', runs.some(({ italic }) => italic) && 'italics']
    .filter(Boolean).join(' and ');
  return !marks ? shortOf(REPLACED) : withShort(`The ${marks} are gone. ${shortOf(REPLACED)}`,
    `You replaced a change and its ${marks}. Undo brings it back.`);
}
/** How long nothing the author goes on to takes away what they must read, in ms. */
export const READ = 8000;
/** @type {WeakMap<HTMLElement, ReturnType<typeof replacedLine>>} */ const replaced = new WeakMap();

/** Only the words: a document field that is filled with them holds them in its own way. @param {unknown} runs */
const wordsIn = (runs) => JSON.stringify(Array.isArray(runs) ? runs.map((each) => each?.text ?? each) : runs);

/** The form's words are about to go in the page. If somebody changed the paragraph while the form was open, they take
 * that change's place, and the bar says so afterwards, above other answers: the author may look at something else then.
 * @param {HTMLElement} editor @param {() => { stored: string, runs: unknown, late?: boolean }} read the paragraph as
 * it is now. `late`: it can still be as before when they are in, until the editor tells of the step
 * @param {string} base what the words were written on @param {unknown} runs the words @param {string} [says]
 * @returns {() => void} says it, once they are in */
export function replacing(editor, read, base, runs, says = REPLACED) {
  const was = read();
  if (was.stored === base || JSON.stringify(was.runs) === JSON.stringify(runs)) return () => {};
  return () => {
    const say = replaced.get(editor) ?? replacedLine(editor);
    /** @type {string | null} */ let mine = null;
    const still = () => {
      const now = read();
      mine ??= now.late && now.stored === was.stored ? null : wordsIn(now.runs);
      return mine === null || mine === wordsIn(now.runs);
    };
    still();
    replaced.set(editor, say);
    say?.(still, says);
  };
}

/** @param {HTMLElement} editor */
function replacedLine(editor) {
  /** What replaced a change, newest last, for as long as it is there. Undo of one leaves what is said of the others.
   * @type {{ still: () => boolean, says: string, at: number }[]} */ let there = [];
  const left = () => there.filter(({ still, at }) => Date.now() - at <= READ && still());
  // Beside what went wrong with a save, and never instead of it.
  const say = wordsLine(editor, () => { there = []; },
    () => editor.hasAttribute('draft-unsaved') ? 'answer' : 'fault');
  if (!say) return null;
  for (const type of ['ops', 'select', 'form-closed']) editor.addEventListener(`bp-agility:${type}`, () => {
    const was = there.at(-1)?.says ?? '';
    there = left();
    const { says = '' } = there.at(-1) ?? {};
    if (says !== was) say(says, shortOf(says));
  });
  return (/** @type {() => boolean} */ still, /** @type {string} */ says) => {
    there = [...left(), { still, says, at: Date.now() }];
    say(says, shortOf(says));
  };
}
