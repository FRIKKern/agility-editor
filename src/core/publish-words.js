// The words that a stored value gives a reader, for the list of what a publish changes. Only named content fields of
// known block types are read. Every other key and value gives nothing, with all that is in it: a page can hold notes
// and settings that nobody meant to show.
import { getTypeContract } from '../model/type-contracts.js';

export const isRecord = (/** @type {any} */ value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const own = (/** @type {any} */ value, /** @type {string} */ key) =>
  isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;

/** Said for a difference that can't be shown, so that the author knows it is there. */
export const UNSEEN = 'Agility can’t show this here. Open the page in Barkpark to see it.';
const FORMAT = 'The words are the same. The formatting is different.';
const PICTURE = 'It has a new picture.', LOOK = 'It looks different.', BEHAVES = 'It behaves differently.';

/** Each content field: what the author calls it, or what is said about it when it has no words of its own. */
const FIELDS = new Map(Object.entries({
  text: ['the text'], content: ['the text'], heading: ['the heading'], title: ['the title'], label: ['the label'],
  caption: ['the caption'], alt: ['the image description'], attribution: ['who said it'], cite: ['the source'],
  summary: ['the summary'], code: ['the code'], value: ['the code'], href: ['where it goes'],
  target: ['what it shows'], items: ['the list'], steps: ['the steps'], tabs: ['the tabs'], columns: ['the columns'],
  rows: ['the rows'], questions: ['the questions'], submit: ['the button'], blocks: ['what is in it'],
  children: ['what is in it'], slots: ['the content'],
  src: ['the picture', PICTURE], child: ['the picture', PICTURE], poster: ['the picture', PICTURE],
  captions: ['the subtitles', 'It has other subtitles.'], level: ['the level', 'It is at another heading level.'],
  align: ['the alignment', 'Its words are aligned differently.'], ordered: ['the numbering', LOOK],
  numbered: ['the numbering', LOOK], start: ['the numbering', LOOK], task: ['the numbering', LOOK],
  width: ['the size', 'It has another size.'], height: ['the size', 'It has another size.'],
  crop: ['the crop', 'Another part of the picture is shown.'], fit: ['the crop', LOOK],
  open: ['how it opens', BEHAVES], collapsed: ['how it opens', BEHAVES], collapsible: ['how it opens', BEHAVES],
  loop: ['how it plays', BEHAVES], sticky: ['how it follows', BEHAVES],
  disabled: ['the button', 'It can or can’t be pressed, unlike before.'],
}));
/** Inside a block: the fields that hold words, in the order they are read. */
const INNER = ['title', 'heading', 'label', 'text', 'content', 'body', 'caption', 'alt', 'summary', 'attribution',
  'cite', 'placeholder', 'options', 'items', 'steps', 'tabs', 'columns', 'rows', 'cells', 'questions', 'submit',
  'blocks', 'children', 'slots'];
/** Kinds of text inside a block that have no contract of their own. */
const INLINE = new Set(['text', 'span', 'list-item', 'listItem', 'item', 'row', 'cell', 'column', 'tab', 'step',
  'section']);
const MARKS = new Set(['italic', 'em', 'bold', 'strong', 'link', 'code', 'underline', 'strike', 'highlight']);

/** Whether a record is of a kind whose words are known. One that doesn't say is a plain part of its block.
 * @param {any} record */
export const known = (record) => {
  const type = own(record, 'type');
  return type === undefined || (typeof type === 'string' && (INLINE.has(type) || getTypeContract(type) !== null));
};
/** @param {any} item */
const marksOf = (item) => {
  const marks = own(item, 'marks');
  return Array.isArray(marks) ? marks.filter((mark) => MARKS.has(own(mark, 'type'))) : [];
};
/** Where a piece of text goes, or ''. @param {any} item */
function linkOf(item) {
  const mark = marksOf(item).find((one) => one.type === 'link');
  const href = own(mark, 'href') ?? own(own(mark, 'attrs'), 'href');
  return typeof href === 'string' && href ? ` (${href})` : '';
}
/** @param {any} item a piece of a line */
const isPiece = (item) => own(item, 'type') === 'text';
/** @param {any} item */
const pieceWords = (item) => [own(item, 'value'), own(item, 'text')].find((one) => typeof one === 'string') ?? '';

/** The words in a content field, in order. @param {any} value @returns {string} */
export function wordsIn(value) {
  if (typeof value === 'string') return value.startsWith('data:') ? '' : value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    // The pieces of one line belong together. Everything else is set apart.
    if (value.length && value.every(isPiece)) return value.map((item) => pieceWords(item) + linkOf(item)).join('');
    return value.map(wordsIn).filter((part) => part.trim()).join(' · ');
  }
  if (!isRecord(value) || !known(value)) return '';
  if (isPiece(value)) return pieceWords(value) + linkOf(value);
  return INNER.map((key) => wordsIn(own(value, key))).filter((part) => part.trim()).join(' · ');
}
/** The formatting of the pieces of text in a value, apart from the words. @param {any} value @returns {string[]} */
function formatIn(value) {
  if (Array.isArray(value)) return value.flatMap(formatIn);
  if (!isRecord(value) || !known(value)) return [];
  if (!isPiece(value)) return INNER.flatMap((key) => formatIn(own(value, key)));
  const marks = marksOf(value).map(({ type }) => type).sort().join();
  return [...pieceWords(value)].map(() => marks);
}

/** What is said about two values of one content field. `note` is there when the words don't say it all.
 * @param {any} from @param {any} to @param {string} [note] @returns {{ from: string, to: string, note?: string }} */
export function said(from, to, note) {
  const a = wordsIn(from), b = wordsIn(to);
  if (note) return { from: '', to: '', note };
  if (a !== b) return { from: a, to: b };
  return { from: '', to: '', note: formatIn(from).join('|') === formatIn(to).join('|') ? UNSEEN : FORMAT };
}

/** A heading's name in the editor. Readers don't get it. @param {any} type @param {string} key */
export const isEditorName = (type, key) => type === 'heading' && key === 'label';
/** The fields of a block that are content, by its type. An unknown type has none.
 * @param {any} type @returns {Set<string>} */
export const contentFields = (type) => new Set((getTypeContract(type)?.fields ?? [])
  .map((path) => path.split('.')[0]).filter((key) => !isEditorName(type, key)));
/** @param {string} key @returns {{ label: string, note?: string }} */
export function fieldName(key) {
  const [label, note] = FIELDS.get(key) ?? ['the look', LOOK];
  return { label, ...(note ? { note } : {}) };
}
/** All the words of a block. @param {any} block */
export function blockText(block) {
  if (!getTypeContract(own(block, 'type'))) return '';
  /** @type {string[]} */ const out = [];
  // `text` and `content` are two places for the same words, and a heading has a third. Readers get the first.
  const same = new Set(['text', 'content', ...(block.type === 'heading' ? ['heading'] : [])]);
  let body = false;
  for (const key of contentFields(block.type)) {
    const words = fieldName(key).note ? '' : wordsIn(own(block, key));
    if (!words.trim() || (body && same.has(key))) continue;
    body ||= same.has(key);
    out.push(words);
  }
  return out.join(' · ');
}
