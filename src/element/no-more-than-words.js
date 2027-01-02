// What a block can lose when all its words are marked and go (across-plan.js). What the page doesn't draw, and nobody
// could see that they marked, is never deleted unseen: a field that isn't known, words beside those that are drawn, a
// picture among the words, a list below the last level. An app can have saved any of them.
import { paragraphWords } from '../model/block-words.js';
import { MAX_LEVELS } from '../model/list-items.js';
import { runValue } from '../model/run-value.js';

/** @import { Block } from '../model/types.js' */

/** What a block can have that is no words, and goes with it when all its words do. */
const LOOKS = /^(id|type|align|level|anchor|tone|ordered|start|task|items|heading|text|content)$/;
/** What an item of a list can have: its words, its tick and the lists in it. */
const ITEM = /^(id|type|text|content|checked|children)$/;
const oneLine = (/** @type {string} */ words) => words.replace(/\s+/g, ' ').trim();

/** Whether all the words a block holds are those that are drawn. @param {Block} block */
export function allShown({ type, items, heading, text, content }) {
  const held = [heading, text, content].filter((value) => value != null)
    .map((value) => oneLine(paragraphWords({ type: 'paragraph', text: value }) ?? `${value}`));
  const words = new Set(held.filter(Boolean)).size;
  // A list with a heading is drawn as the heading alone.
  if (type === 'list') return heading == null && !words && !tooDeep(items, 0);
  return words < 2 && ![items ?? []].flat().length;
}
/** Whether there are lists below the last level that is drawn. @param {any} items @param {number} level
 * @returns {boolean} */
function tooDeep(items, level) {
  return [items ?? []].flat().some((item) => [item?.children ?? []].flat().some((list) =>
    level >= MAX_LEVELS || tooDeep(list?.items, level + 1)));
}

/** Whether a text is words and how they look, with nothing among them that isn't drawn, as a picture. Each piece has
 * its words in one place. @param {any} value @returns {boolean} */
function wordsAlone(value) {
  if (value == null || typeof value !== 'object') return true;
  if (Array.isArray(value)) return value.every(wordsAlone);
  const held = Object.entries(value).filter(([key, its]) => its != null && key !== 'type' && key !== 'marks');
  return /^(text|code|paragraph)$/.test(value.type ?? 'text') && held.length < 2 && held.every(([key, its]) =>
    key === 'value' ? runValue(value.type, its) !== undefined
      : /^(heading|text|content|inline|runs|children|blocks)$/.test(key) && wordsAlone(its));
}
/** The same for the texts of a block. @param {Block} block */
export const bare = ({ heading, text, content }) => [heading, text, content].every(wordsAlone);

/** Whether a block has no more than its words, and how they look. @param {Block} block @returns {boolean} */
export function noMore(block) {
  return Object.entries(block).every(([key, value]) => value == null || LOOKS.test(key)) && bare(block)
    && (block.items == null || (Array.isArray(block.items) && block.items.every(plainItem)));
}
/** The same for an item of a list, and the lists in it. Its words are text or pieces of text. @param {any} item
 * @returns {boolean} */
function plainItem(item) {
  if (typeof item !== 'object' || Array.isArray(item)) return wordsAlone(item);
  if (!item || !Object.entries(item).every(([key, value]) => value == null || ITEM.test(key))) return false;
  const { text, content, children } = item, words = text ?? content ?? '';
  return (text == null || content == null) && (typeof words !== 'object' || Array.isArray(words)) && wordsAlone(words)
    && (children == null || (Array.isArray(children)
      && children.every((list) => list?.type === 'list' && noMore(list) && allShown(list))));
}
