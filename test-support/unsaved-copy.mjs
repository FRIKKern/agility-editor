// A page with one changed block, and what Copy my edit takes of it (../src/chrome/unsaved-words.js).
import { unsavedWords } from '../src/chrome/unsaved-words.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';

export const HREF = 'https://example.org/a?b=1&c=2';
export const OTHER = { id: 'y', type: 'paragraph', text: 'Unchanged' };
/** These words, and one more in italic, which may be a link. */
export const rich = (/** @type {string} */ words, href = '') =>
  portableParagraph([{ text: `${words} ` }, { text: 'softly', italic: true, ...href && { href } }]);
export const page = (/** @type {any[]} */ ...blocks) => /** @type {any} */ ({ id: 's1', type: 'section', blocks });
/** What is copied when only this block has changed. @param {any} block @param {object} [more] fields and values */
export const copyOf = (block, more = {}) => unsavedWords({ section: page({ id: 'x', ...block }, OTHER), ...more },
  /** @type {any} */ ({ rev: '1', section: page({ id: 'x', type: 'paragraph', text: 'Old' }, OTHER), ...more }));
