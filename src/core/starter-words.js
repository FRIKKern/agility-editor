// The words and link a block palette template starts with, read from the catalogue so the two never drift. A block
// that still carries them publishes as inserted; the Web proof names it in a note of its own and hides nothing.
// Blocks, lists and notes are read as own data once per call, with built-ins taken at load (starter-words-read.js).
import { canvasLabel, shortLabel } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { actionWords, blockWords, headingWords, isMetric, paragraphWords } from '../model/block-words.js';
import { boundField, displayBlock } from '../model/bound-display.js';
import { formWords } from '../model/form-words.js';
import { listItemKey } from '../model/list-items.js';
import { isList, ownRecord } from '../model/own-data.js';
import { withoutStop } from '../model/short-label.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import {
  append, blank, endsQuotedStop, flatOne, holds, host, joined, lookup, memo, normal, once, primitiveText, put,
  readRecord, readRecords, recordOrBlank, setOf, snapshot, textOr, trim,
} from './starter-words-read.js';

/** @typedef {import('./starter-words-read.js').Memo} Memo */
/** @typedef {{ index: number, value: string, plain: boolean }} Hit `plain`: stored as text, not in an object */

/** The slots a template fills with words for the author to replace: never its type, tone, kind or level. */
const WORD_SLOTS = ['heading', 'text', 'title', 'intro', 'label', 'caption', 'attribution', 'alt', 'items'];
/** The slots a template fills with a link for the author to replace. */
const LINK_SLOTS = ['href'];
/** More starter blocks than this are named in one sentence. */
const ALONE_MAX = 3;
/** What the author does about them: the note says what's wrong, then this. */
export const STARTER_NEXT = 'Write your own before you publish.';

/** @type {Map<string, Set<string>>} each block type's starter words and links, by `type slot` */
const STARTERS = new Map();
/** @type {Map<string, string>} the palette's name for a block type: a figure is an "Image" */
const NAMES = new Map();
for (const { metadata, members } of COMPOSITIONS) {
  for (const { block } of members) {
    const record = /** @type {Record<string, unknown>} */ (block);
    if (metadata.group === 'basics') NAMES.set(block.type, metadata.title);
    for (const slot of [...WORD_SLOTS, ...LINK_SLOTS]) {
      const values = [record[slot]].flat().filter((value) => typeof value === 'string' && value.trim());
      const read = LINK_SLOTS.includes(slot) ? normal : (/** @type {string} */ value) => value;
      const key = `${block.type} ${slot}`;
      if (values.length) STARTERS.set(key, new Set([...(STARTERS.get(key) ?? []), ...values.map(read)]));
    }
  }
}

/** The words of an item stored as an object, as a checked one is, where the page reads them; none for rich text.
 * @param {unknown} item */
function itemValue(item) {
  const data = ownRecord(item);
  return isList(data.text) ? undefined : data[listItemKey(data)];
}

/** The indices of `block[slot]`'s flat values that are a starter of the block's type, and those values. An object
 * counts only as an item of a list the page draws: not under a field's value or a heading.
 * @param {Record<string, unknown>} block @param {string} slot @param {(value: string) => string} read
 * @returns {Hit[]} */
function starterIndices(block, slot, read) {
  const type = block.type;
  const starters = typeof type === 'string' ? lookup(STARTERS, `${type} ${slot}`) : undefined;
  /** @type {Hit[]} */ const out = [];
  if (starters === undefined) return out;
  const values = flatOne(block[slot]);
  const drawn = slot === 'items' && isList(block[slot]) && !boundField(block) && typeof block.heading !== 'string';
  for (let index = 0; index < values.length; index++) {
    const plain = typeof values[index] === 'string', value = drawn && !plain ? itemValue(values[index]) : values[index];
    if (typeof value === 'string' && holds(starters, read(value))) append(out, { index, value, plain });
  }
  return out;
}

/** Whether `value` is what that one slot starts as. @param {string} type @param {string} slot @param {string} value */
export const startsAs = (type, slot, value) => starterIndices({ type, [slot]: value }, slot, trim).length > 0;

/** The inspector's name for a visible word slot. @param {Record<string, unknown>} block @param {string} slot */
function wordField(block, slot) {
  if (block.type === 'form') return `form-${slot}`;
  if (isMetric(block)) return slot === 'title' ? 'metricFigure' : 'metricLabel';
  if (slot === 'text' && block.type === 'callout') return 'body';
  if (slot === 'text' && block.type === 'quote') return 'quote';
  return slot === 'items' ? 'list-item' : slot;
}

/** Canonical slots for the words a reader sees, including headings saved by earlier templates.
 * @param {Record<string, unknown>} block @param {Memo} seen @returns {Record<string, unknown>} */
function visibleSlots(block, seen) {
  const type = block.type, out = blank();
  put(out, 'type', type);
  switch (type) {
    case 'heading': put(out, 'heading', headingWords(block)); return out;
    case 'paragraph': put(out, 'text', paragraphWords(/** @type {never} */ (block))); return out;
    case 'action': put(out, 'label', actionWords(block)); return out;
    case 'form': {
      const form = formWords(block);
      put(out, 'title', form?.title);
      put(out, 'intro', form?.intro);
      return out;
    }
    case 'quote':
    case 'callout': {
      const words = recordOrBlank(blockWords(block), seen);
      put(out, 'title', words.title);
      put(out, 'text', words.text);
      put(out, 'attribution', words.attribution);
      return out;
    }
    default: return block;
  }
}

/** How the palette names the block, and its words without their full stop: a metric by its figure alone,
 * "Metric “00%”", a paragraph "Paragraph “Describe the feature”", so no list puts a comma after a stop in quotes.
 * @param {Record<string, unknown>} block @param {Memo} seen */
function named(block, seen) {
  const type = block.type;
  const title = isMetric(block) ? recordOrBlank(blockWords(block), seen).title
    : type === 'heading' ? headingWords(block) : type === 'action' ? actionWords(block) : undefined;
  const kind = isMetric(block) ? 'Metric'
    : (typeof type === 'string' ? lookup(NAMES, type) : undefined) ?? typeName(type);
  const label = typeof title === 'string' && trim(title) ? trim(title) : canvasLabel(/** @type {never} */ (block));
  return `${kind} “${shortLabel(withoutStop(textOr(label)))}”`;
}

/** What a reader sees of an own copy of a block, read once more as own data in the call's memo, so a copy it
 * already holds costs nothing. @param {Record<string, unknown>} data @param {unknown} doc @param {unknown} fields
 * @param {Memo} seen */
const shownOf = (data, doc, fields, seen) => recordOrBlank(
  displayBlock(/** @type {never} */ (data), /** @type {never} */ (doc), /** @type {never} */ (fields)), seen);

/** The starter words a visible copy shows, slot by slot. @param {Record<string, unknown>} visible @param {Memo} seen */
function wordHits(visible, seen) {
  /** @type {(Hit & { slot: string })[]} */ const out = [];
  for (let i = 0; i < WORD_SLOTS.length; i++) {
    const hits = starterIndices(visible, WORD_SLOTS[i], trim);
    for (let j = 0; j < hits.length; j++) {
      append(out, { ...hits[j], slot: WORD_SLOTS[i] });
    }
  }
  return out;
}

/**
 * The words `block` still shows from its template, trimmed: a box or field that opens on one of them opens with it
 * selected, so typing replaces it. Never throws.
 * @param {unknown} block @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {Set<string>}
 */
export function starterWords(block, doc, fields) {
  try {
    const seen = memo(), data = readRecord(block, seen);
    if (!data) return setOf([]);
    const hits = wordHits(visibleSlots(shownOf(data, snapshot(doc, seen), snapshot(fields, seen), seen), seen), seen);
    /** @type {string[]} */ const words = [];
    for (let i = 0; i < hits.length; i++) append(words, trim(hits[i].value));
    return setOf(words);
  } catch { return setOf([]); }
}

/**
 * Each block, in order, whose words are still its template's starter words or whose link is still the starter link
 * of the same type and slot: "Action “Name this link” still says its starter words and links to example.com." Pass
 * the blocks readers see (a block they miss is named as such). Never throws.
 * @param {unknown} blocks @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ blockId: string, alone: string, item: string, words: boolean, fix?: string, fieldIndex?: number }[]}
 */
export function starterNotes(blocks, doc, fields) {
  /** @type {ReturnType<typeof starterNotes>} */ const notes = [];
  try {
    const seen = memo(), records = readRecords(blocks, seen), docData = snapshot(doc, seen);
    const titles = snapshot(fields, seen), made = memo();
    for (let b = 0; b < records.length; b++) {
      // A block that appears more than once is one copy, so its note is made once and copied.
      const note = once(made, records[b], () => noteOf(records[b], docData, titles, seen));
      if (note) append(notes, { ...note });
    }
    return notes;
  } catch { return []; }
}

/** One block's note, or null when it shows no starter words or link. @param {Record<string, unknown>} data
 * @param {unknown} docData @param {unknown} titles @param {Memo} seen
 * @returns {ReturnType<typeof starterNotes>[number] | null} */
function noteOf(data, docData, titles, seen) {
  const shown = shownOf(data, docData, titles, seen);
  const hits = wordHits(visibleSlots(shown, seen), seen);
  const words = hits.length > 0;
  const links = starterIndices(shown, 'href', normal);
  const link = links.length ? host(normal(links[0].value)) : '';
  if (!words && !link) return null;
  const name = named(shown, seen);
  /** @type {string[]} */ const said = [];
  if (words) append(said, 'says its starter words');
  if (link) append(said, `links to ${link}`);
  const item = link ? `${name} (${words ? 'also ' : ''}links to ${link})` : name;
  // For words in an object the note names the block alone: the Proof note's Show would open the first item.
  let hit, plain = 0;
  for (let i = 0; i < hits.length; i++) if (hits[i].plain) hit = plain++ ? undefined : hits[i];
  /** @type {ReturnType<typeof starterNotes>[number]} */
  const note = { blockId: primitiveText(data.id), alone: `${name} still ${joined(said, ' and ')}.`, item, words };
  if (hit !== undefined) put(note, 'fix', wordField(shown, hit.slot));
  if (hit !== undefined && hit.slot === 'items') put(note, 'fieldIndex', hit.index);
  return note;
}

/**
 * The note's starter words: a sentence for each of up to three blocks, past that one sentence naming them all:
 * "5 blocks still have their starter words: Heading “Introduce your page”, …, Action “Name this link” (also links
 * to example.com)." Either way it ends on what to do: STARTER_NEXT. Notes are read as own data; never throws.
 * @param {ReturnType<typeof starterNotes>} notes @returns {string}
 */
export function starterText(notes) {
  try { return noteText(readRecords(notes)); } catch { return ''; }
}

/** The text of notes read as own data. @param {Record<string, unknown>[]} read @returns {string} */
function noteText(read) {
  if (!read.length) return '';
  /** @type {string[]} */ const alone = [], items = [];
  let all = true;
  for (let i = 0; i < read.length; i++) {
    append(alone, textOr(read[i].alone));
    append(items, textOr(read[i].item));
    if (!read[i].words) all = false;
  }
  if (read.length <= ALONE_MAX) return `${joined(alone, '\n')} ${STARTER_NEXT}`;
  const what = all ? 'starter words' : 'starter words or link';
  const list = joined(items, ', ');
  // A list that ends on quoted words with their own ? or ! keeps it: “Ready?” not “Ready?”..
  const stop = endsQuotedStop(list) ? '' : '.';
  return `${read.length} blocks still have their ${what}: ${list}${stop} ${STARTER_NEXT}`;
}
