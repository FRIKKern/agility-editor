// Where each text of a block keeps its words. What is drawn as its words is what opens, on the canvas and in the panel.
// Old pages keep them under other names than new ones do: a heading's in `text`, a paragraph's in `content`, or only a
// `label`, which is drawn in their place. What is written goes to the text's own field, and over what hides it.
import { bodyKey, blockWords, hasText, hasWordSource, isMetric, paragraphWords } from './block-words.js';
import { isList, ownData } from './own-data.js';

/** The key a text without words would have them in, by its field (../canvas/text-host.js, the panel's inputs). */
const NEW = /** @type {Record<string, string>} */ ({
  __proto__: null, heading: 'heading', text: 'text', quote: 'text', body: 'text', metricLabel: 'text',
  caption: 'caption', label: 'label',
});
const trim = String.prototype.trim, apply = Reflect.apply;

/** Whether `field` is a text with words of its own. @param {string} field */
export const isWordField = (field) => NEW[field] !== undefined;

/** The first key that holds anything, in the order the surfaces read them; '' for none.
 * @param {Record<string, any>} b @param {string} field */
function heldAt(b, field) {
  if (field === 'heading' && b.heading != null) return 'heading';
  if (field === 'heading') return b.text != null ? 'text' : b.content != null ? 'content' : '';
  if (field === 'caption') return b.caption != null ? 'caption' : b.text != null ? 'text' : '';
  if (field === 'label') {
    return typeof b.text === 'string' ? 'text' : b.label != null && (hasText(b.label) || typeof b.label !== 'string')
      ? 'label' : '';
  }
  if (field !== 'text' && blockWords(b)?.text) return bodyKey(b);
  if (hasWordSource(b.text)) return 'text';
  // An empty list in a quote is no words, and is written over.
  if (field === 'text' ? hasWordSource(b.content) : typeof b.content === 'string') return 'content';
  return b.text != null ? 'text' : field === 'text' && b.content != null ? 'content' : '';
}

/** The name that is drawn in place of the words, for a block that has none. @param {Record<string, any>} b
 * @param {string} field */
function nameAt(b, field) {
  if ((field === 'body' && hasText(b.title)) || isMetric(b)) return '';
  if (NEW[field] === 'text' && hasWordSource(b.content)) return '';
  return hasText(b.label) ? 'label' : hasText(b.title) ? 'title' : hasText(b.name) ? 'name'
    : field === 'label' && hasText(b.heading) ? 'heading' : '';
}

/** The words of a field as they are drawn, and the key they are in. `words` is null when they aren't plain text (a
 * list, a number, an object): such a text isn't opened.
 * @param {unknown} block @param {string} field @returns {{ key: string, words: string | null }} */
export function storedWords(block, field) {
  const b = /** @type {Record<string, any>} */ (ownData(block) ?? ownData(0)), key = heldAt(b, field);
  if (key) {
    const words = key === 'slots.body' ? blockWords(b)?.text : b[key];
    // Written as a new one is, as an empty list in a quote.
    if (field === 'heading' && key !== field && isList(words) && !words.length) return { key: field, words: '' };
    return { key, words: typeof words === 'string' ? words : null };
  }
  const name = nameAt(b, field);
  if (!name) return { key: NEW[field], words: '' };
  return { key: name, words: apply(trim, b[name], []) };
}

/** The field a text's words are written to, as new pages keep them. @param {Record<string, any>} b
 * @param {string} field */
function ownAt(b, field) {
  if (field === 'label') return typeof b.text === 'string' ? 'text' : 'label';
  if (field === 'heading' || field === 'text' || field === 'caption') return field;
  return hasWordSource(b.text) ? 'text' : typeof b.content === 'string' ? 'content' : bodyKey(b);
}

/** Whether an older place has words, or anything else that is shown as words. @param {unknown} value */
const held = (value) => value != null
  && (typeof value === 'string' ? hasText(value) : !isList(value) || value.length > 0);

/** What writing `value` puts in the block, key by key: the text's own field, and any older place, already there with
 * words, that some reader takes first. Barkpark takes a list in `content`, a heading's `text` and a button's `label`;
 * Email a number in `text` before `content`. A name that was drawn as the words is what a screen reader hears first.
 * @param {unknown} block @param {string} field @param {string} value @returns {[string, unknown][]} */
export function writtenWords(block, field, value) {
  const b = /** @type {Record<string, any>} */ (ownData(block) ?? ownData(0)), own = ownAt(b, field);
  /** @type {[string, unknown][]} */ const set = [[own, value]];
  const put = (/** @type {string} */ key, /** @type {unknown} */ to) => { set[set.length] = [key, to]; };
  if (field === 'caption') return set;
  if (field === 'label') {
    if (own === 'text' && held(b.label)) put('label', value);
    return set;
  }
  if ((field === 'heading' || own === 'content') && held(b.text)) put('text', value);
  if (own !== 'content' && isList(b.content) && b.content.length) {
    put('content', value === '' ? [] : [{ type: 'text', value }]);
  }
  const name = heldAt(b, field) ? '' : nameAt(b, field);
  // Email shows a paragraph's title above its words, so there it would be said twice.
  if (name) put(name, field === 'text' && name === 'title' ? '' : value);
  return set;
}

/** The text of each block that `replacesUnseen` asks about. @type {Record<string, string>} */
const TEXT_OF = /** @type {any} */ ({ __proto__: null, heading: 'heading', paragraph: 'text', quote: 'quote',
  callout: 'body', action: 'label', button: 'label', link: 'label' });
const PLACES = ['heading', 'text', 'content', 'label', 'title', 'name'];
const oneLine = (/** @type {string} */ words) => words.replace(/\s+/g, ' ').trim();
const plainRun = (/** @type {any} */ run) => typeof run === 'string' || (run?.type === 'text' && !run.marks?.length
  && Object.keys(run).every((key) => key === 'type' || key === 'value' || key === 'text' || key === 'marks'));

/** Whether `set` puts new words over others than those the author saw, or over marks or links.
 * @param {any} block @param {Record<string, unknown>} set @param {string} [seen] the words in the box */
export function replacesUnseen(block, set, seen) {
  const field = TEXT_OF[block?.type], shown = field ? seen ?? storedWords(block, field).words ?? '' : '';
  if (!field) return false;
  return PLACES.some((key) => {
    // A callout's title, and the like, have fields of their own.
    const was = block[key];
    if (!Object.hasOwn(set, key) || !held(was) || (key === 'title' && field === 'body')) return false;
    if (typeof was !== 'object') return oneLine(`${was}`) !== oneLine(shown);
    const words = oneLine(paragraphWords({ type: 'paragraph', text: was }) ?? '');
    return !isList(was) || !was.every(plainRun) || (words !== '' && words !== oneLine(shown));
  });
}
