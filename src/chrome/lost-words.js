// What an author is told before the page is replaced: exactly which of their words will be lost, and how to keep them.
// Load the newer version, Reset and Undo reset ask with these words, and only when there is something to lose.

/** What the author has begun and the page hasn't got: words in a form or a field, a picture (HOLDS_WHAT in
 * standalone-save-state.js). `typed`: the words themselves.
 * @typedef {{ words?: boolean, picture?: boolean, first?: string, typed?: () => Typed[] }} Held */
/** Words that aren't in the page: `at`: the name of where they stand, `id`: their block, or `on`: its name.
 * `words`: '' for what was emptied.
 * @typedef {{ at: string, words: unknown, id?: string | null, on?: string }} Typed */

const FOR_GOOD = 'This can’t be undone.';
const say = (/** @type {(string | false)[]} */ ...lines) => lines.filter(Boolean).join(' ');

// Both answers are in sight on a phone with 200 % text, so the questions say it in few words.
/** The same in fewer words, and the page Undo reset has: `alone`, or in few words `beside` the others.
 * @param {Held} held @param {boolean} kept @param {string} alone @param {string} beside */
const lost = ({ words, picture }, kept, alone, beside) => [words && 'words you haven’t applied',
  picture && 'the picture on its way', kept && (words || picture ? beside : alone)].filter(Boolean);
/** @param {(string | false | undefined)[]} all @param {'and' | 'or'} joined */
const list = (all, joined) => all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} ${joined} ${all.at(-1)}`;

const willBeLost = (/** @type {(string | false | undefined)[]} */ all) => {
  const [first = '', ...rest] = list(all, 'and');
  return first && `${first.toUpperCase()}${rest.join('')} will be lost.`;
};

/** Before Load. '' when nothing is lost. @param {boolean} mine whether the page holds what the server hasn't got
 * @param {Held} held @param {boolean} kept whether Undo reset has a page @param {boolean} [copied] whether Copy my edit
 * takes words that aren't applied. It never takes the page that Undo reset has, or a picture. */
export function loadLoses(mine, held, kept, copied = false) {
  const others = lost(held, kept, 'the page from before Reset', 'the page before Reset');
  if (!mine && !copied) return others.length ? `${willBeLost(others)} ${FOR_GOOD}` : '';
  const keeps = !mine ? others.length > 1 ? 'those words' : 'them'
    : copied ? kept ? 'those words too' : 'your words' : others.length ? 'the edit’s words' : 'its words';
  return `${willBeLost([...mine ? ['your unsaved edit'] : [], ...others])} Press Copy my edit first to keep ${keeps}.`;
}

/** Before Reset. @param {string} yours what Undo reset brings back, or '' for a page without blocks
 * @param {Held} held @param {boolean} kept whether Undo reset has a page already */
export function resetLoses(yours, held, kept) {
  const older = 'the page before the last Reset';
  if (!yours) return say('The page has no blocks, so none are removed. Undo reset empties it again.',
    willBeLost(lost(held, kept, older, older)));
  const not = list(lost(held, kept, older, 'the page before that'), 'or');
  return `Your ${yours} will be removed. Undo reset brings ${yours === '1 block' ? 'it' : 'them'} back until you ${
    not ? `reload, but not ${not}` : 'reload'}.`;
}

/** Before Undo reset, when something has been written since the Reset. @param {Held} held */
export const undoLoses = ({ words, picture }) => say('The page from before Reset comes back.',
  `What you have written since will be lost${words ? ', also in an open form or field' : ''}.`,
  Boolean(picture) && 'So will the picture on its way.', FOR_GOOD);

/** Makes the browser ask before the page is left. @param {BeforeUnloadEvent} event */
export function askFirst(event) {
  event.preventDefault();
  event.returnValue = true;
}

/** @type {WeakMap<object, Set<(typed: boolean) => void>>} */ const listeners = new WeakMap();
/** Hears each time the author has begun something that isn't in the page. `typed`: with a key, just now.
 * @param {object} editor @param {(typed: boolean) => void} run */
export function onNewWords(editor, run) {
  listeners.set(editor, (listeners.get(editor) ?? new Set()).add(run));
}
export const tellNewWords = (/** @type {object} */ editor, /** @type {boolean} */ typed) => {
  for (const run of listeners.get(editor) ?? []) run(typed);
};

/** @type {WeakMap<object, Map<string, () => Typed[]>>} */ const holders = new WeakMap();
/** `read` answers what the author has written in one part of the page's panels and isn't in the page.
 * @param {object} editor @param {string} part @param {() => Typed[]} read */
export function holdTyped(editor, part, read) {
  holders.set(editor, (holders.get(editor) ?? new Map()).set(part, read));
}
export const typedBy = (/** @type {object} */ editor) =>
  [...holders.get(editor)?.values() ?? []].flatMap((read) => read());
