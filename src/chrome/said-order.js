// Which parts of the bar's place for words (said-place.js) are shown: the first in ORDER that has something to say, and
// what may stand beside it.

/** What went wrong, as a failed save; what is wrong in a closed form, lost words until they are read, and that the page
 * couldn't be drawn; the answer to what the author just did (moves, Undo, Reset, a step that was refused); what stands,
 * as what must be fixed or that Undo starts over; words that were refused, which stand beside all of those; "Saving…";
 * whether the page is checked.
 * @typedef {'error' | 'fault' | 'answer' | 'stands' | 'unsaved' | 'saving' | 'check'} Kind */
/** @typedef {import('./said-place.js').Part} Part */
/** @type {Kind[]} */
export const ORDER = ['error', 'fault', 'answer', 'stands', 'unsaved', 'saving', 'check'];

/** @param {Part[]} parts @param {Element | null} focus */
export function choose(parts, focus) {
  const kinds = new Map(parts.map((part) => [part, part.kind()]));
  const rank = (/** @type {Part} */ part) => ORDER.indexOf(/** @type {Kind} */ (kinds.get(part)));
  const now = parts.filter((part) => part.speaks()).sort((a, b) => rank(a) - rank(b) || b.at - a.at);
  const first = now[0], top = first && kinds.get(first);
  /** It says which of the author's words are gone. */
  const words = (/** @type {Part} */ { box }) => !!box.querySelector('[data-words]');
  const lost = now.some((part) => kinds.get(part) === 'fault' && words(part));
  const beside = (/** @type {Part} */ part) => {
    const kind = kinds.get(part);
    if (kind === 'unsaved') return true;
    // An answer that only waits to be read never hides what stands (../element/still-said.js).
    if (top === 'stands' || (top === 'answer' && first.until?.())) return kind === 'stands';
    if (top !== 'error' && top !== 'fault') return false;
    if (words(part)) return true;
    // An answer may offer the way out of the error, as Undo reset.
    if (top === 'error') return kind === 'answer' && !!part.box.querySelector('ui-button:not([hidden])');
    // Lost words never hide what is wrong in a field. What the author must know at once stands beside either.
    return kind === 'fault' ? lost : kind === 'answer' && !!(part.beside || part.fewer?.beside) && !!part.last;
  };
  return { kinds, first, top, stands: now.some((part) => kinds.get(part) === 'stands'),
    shown: new Set(parts.filter((part) => part === first || (focus && part.box.contains(focus))
      || (now.includes(part) && beside(part)))) };
}
