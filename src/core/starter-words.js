// The words and link a block palette template starts with, read from the catalogue so the two never drift. A block
// that still carries them publishes as inserted; the Web proof names it in a note of its own and hides nothing.
// Blocks, lists and notes are read as own data once per call, with built-ins taken at load (starter-words-read.js).
import { canvasLabel, shortLabel } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { actionWords, blockWords, headingWords, isMetric } from '../model/block-words.js';
import { displayBlock } from '../model/bound-display.js';
import { withoutStop } from '../model/short-label.js';
import { COMPOSITIONS, QUESTION } from './block-template-catalog.js';
import { visibleSlots, wordField } from './starter-visible.js';
import {
  append, blank, endsQuotedStop, flatOne, holds, host, joined, lookup, memo, normal, once, primitiveText, put,
  readRecord, readRecords, recordOrBlank, setOf, snapshot, textOr, trim,
} from './starter-words-read.js';

/** @typedef {import('./starter-words-read.js').Memo} Memo */

/** The slots a template fills with words for the author to replace: never its type, tone, kind or level. */
const WORD_SLOTS = ['heading', 'text', 'title', 'label', 'caption', 'attribution', 'alt', 'items', 'below', 'intro',
  'question'];
/** The slots a template fills with a link for the author to replace. */
const LINK_SLOTS = ['href'];
/** More starter blocks than this are named in one sentence. */
const ALONE_MAX = 3;
/** What the author does about them: the note says what's wrong, then this. */
export const STARTER_WORDS = 'Still uses starter words.', STARTER_NEXT = 'Write your own before you publish.';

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

STARTERS.set('list below', STARTERS.get('list items') ?? new Set()).set('form question', new Set([QUESTION]));
/** What a new list said before. An author may well write one of them, so only all three count. */
const OLD_LIST = ['First point', 'Second point', 'Third point'];

/** @param {string} words */
const isOld = (words) => words === OLD_LIST[0] || words === OLD_LIST[1] || words === OLD_LIST[2];
/** Whether a list still has all of its old template's items. @param {unknown[]} values */
function untouched(values) {
  let left = 0;
  for (let i = 0; i < OLD_LIST.length; i++) {
    for (let j = 0; j < values.length; j++) if (textOr(values[j]) === OLD_LIST[i]) { left++; break; }
  }
  return left === OLD_LIST.length;
}

/** The indices of `block[slot]`'s flat values that are a starter of the block's type, and those values.
 * @param {Record<string, unknown>} block @param {string} slot @param {(value: string) => string} read
 * @returns {{ index: number, value: string }[]} */
function starterIndices(block, slot, read) {
  const type = block.type;
  const starters = typeof type === 'string' ? lookup(STARTERS, `${type} ${slot}`) : undefined;
  /** @type {{ index: number, value: string }[]} */ const out = [];
  if (starters === undefined) return out;
  const values = flatOne(block[slot]), old = slot === 'items' && untouched(values);
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (typeof value !== 'string') continue;
    if (holds(starters, read(value)) || (old && isOld(read(value)))) append(out, { index, value });
  }
  return out;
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
  /** @type {{ slot: string, index: number, value: string }[]} */ const out = [];
  for (let i = 0; i < WORD_SLOTS.length; i++) {
    const hits = starterIndices(visible, WORD_SLOTS[i], trim);
    for (let j = 0; j < hits.length; j++) {
      append(out, { slot: WORD_SLOTS[i], index: hits[j].index, value: hits[j].value });
    }
  }
  return out;
}

/** The words `block` still shows from its template, with the slot each stands in, and last its link when that is
 * still the template's (`href`). Never throws.
 * @param {unknown} block @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {{ slot: string, value: string }[]} */
export function starterHits(block, doc, fields) {
  try {
    const seen = memo(), data = readRecord(block, seen);
    if (!data) return [];
    const shown = shownOf(data, snapshot(doc, seen), snapshot(fields, seen), seen);
    /** @type {{ slot: string, value: string }[]} */ const hits = wordHits(visibleSlots(shown, seen), seen);
    const links = starterIndices(shown, 'href', normal);
    for (let i = 0; i < links.length; i++) append(hits, { slot: 'href', value: links[i].value });
    return hits;
  } catch { return []; }
}

/**
 * The words `block` still shows from its template, trimmed: a box or field that opens on one of them opens with it
 * selected, so typing replaces it. Never throws.
 * @param {unknown} block @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {Set<string>}
 */
export function starterWords(block, doc, fields) {
  const hits = starterHits(block, doc, fields);
  /** @type {string[]} */ const words = [];
  for (let i = 0; i < hits.length; i++) if (hits[i].slot !== 'href') append(words, trim(hits[i].value));
  return setOf(words);
}

/**
 * Each block, in order, whose words are still its template's starter words or whose link is still the starter link
 * of the same type and slot: "Action “Name this link” still says its starter words and links to example.com." Pass
 * the blocks readers see (a block they miss is named as such). Never throws.
 * @param {unknown} blocks @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ blockId: string, name: string, alone: string, item: string, words: boolean, fix?: string,
 *   fieldIndex?: number }[]}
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
  const hit = hits.length === 1 ? hits[0] : undefined;
  /** @type {ReturnType<typeof starterNotes>[number]} */
  const note = { blockId: primitiveText(data.id), name, alone: `${name} still ${joined(said, ' and ')}.`, item, words };
  const fix = hit && wordField(shown, hit.slot, hit.index);
  if (fix) put(note, 'fix', fix);
  if (hit !== undefined && hit.slot === 'items') put(note, 'fieldIndex', hit.index);
  if (link && !words) put(note, 'fix', 'href');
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
