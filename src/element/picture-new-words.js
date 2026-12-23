// What the bar says of a picture dropped where there is none (picture-new.js). Each has a form that fits one line.
import { mailHides } from '../chrome/image-file.js';
import { comingWords, landedWords } from '../chrome/picture-said.js';
import { shortOf, withShort } from '../chrome/said-fit.js';

/** @typedef {import('../chrome/image-file.js').Chosen} Chosen */

/** The letters one line on a phone has room for. */ const LINE = 44;
export const goneWords = (/** @type {string} */ name) => withShort(
  `“${name}” was not added, since the block it was dropped at is gone.`, 'Not added: the block there is gone.');
export const REFUSED = withShort('The picture was not added: the editor is busy or read-only. Try again.',
  'The picture was not added. Try again.');
export const FAILED = 'The picture was not added. Try again.';
/** The host's words can be any length: on a phone they are cut at a word. @param {string} text */
const oneLine = (text) => text.length <= LINE ? text : `${text.slice(0, LINE).replace(/[\s.,:;]+\S*$/, '')}…`;
/** @param {string} name @param {string} why the host's own words */
export const refusedWords = (name, why) => withShort(`“${name}” was not added. ${why}`, oneLine(`Not added: ${why}`));
export const hereWords = (/** @type {string} */ name) => `“${name}” is on the page now.`;
/** For an author who has gone on. What there may be to do about it goes first.
 * @param {string} name @param {Chosen} made */
export function lookWords(name, made) {
  const about = landedWords(made), here = hereWords(name);
  return withShort(`${here} ${about}`.trim(), made.worse || mailHides(made.src ?? '') ? shortOf(about) : here);
}
export const allComing = (/** @type {string[]} */ [name, ...more]) => more.length
  ? withShort(`Getting ${more.length + 1} pictures ready for the page…`, `Getting ${more.length + 1} pictures ready…`)
  : name === undefined ? '' : comingWords(name);
const READY = withShort('The picture is ready. It goes in when you have finished the text you are writing.',
  'Ready. It goes in after the open text.');
const ALL_READY = withShort('The pictures are ready. They go in when you have finished the text you are writing.',
  'Ready. They go in after the open text.');
/** With a text open, once all of them are ready. @param {number} many */
export const readyWords = (many) => many > 1 ? ALL_READY : READY;
