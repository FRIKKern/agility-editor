// The words and link a block palette template starts with, read from the catalogue so the two never drift. A block
// that still carries them publishes as inserted; the Web proof names it in a note of its own and hides nothing.
import { isRecord } from '../model/binding.js';
import { blockName, shortLabel } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { blockWords, isMetric } from '../model/block-words.js';
import { displayBlock } from '../model/bound-display.js';
import { COMPOSITIONS } from './block-template-catalog.js';

/** The slots a template fills with words for the author to replace: never its type, tone, kind or level. */
const WORD_SLOTS = ['heading', 'text', 'title', 'label', 'caption', 'attribution', 'alt', 'items'];
/** The slots a template fills with a link for the author to replace. */
const LINK_SLOTS = ['href'];
/** More starter blocks than this are named in one sentence. */
const ALONE_MAX = 3;

/** A link as the browser reads it, so `https://example.com` matches `https://example.com/`. @param {string} href */
function normal(href) {
  try { return new URL(href.trim()).href; } catch { return href.trim(); }
}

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

/** Whether one of the block's slots still holds a starter of its type.
 * @param {Record<string, unknown>} block @param {string[]} slots @param {(value: string) => string} read */
function keeps(block, slots, read) {
  return slots.some((slot) => {
    const starters = STARTERS.get(`${block.type} ${slot}`);
    return starters && [block[slot]].flat().some((value) => typeof value === 'string' && starters.has(read(value)));
  });
}

/** @param {string} href */
function host(href) {
  try { return new URL(href).hostname; } catch { return href; }
}

/** How the palette names the block, and its words: a metric by its figure alone, "Metric “00%”".
 * @param {Record<string, unknown>} block @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
function named(block, doc, fields) {
  const title = isMetric(block) ? blockWords(displayBlock(/** @type {any} */ (block), doc, fields))?.title.trim() : '';
  const kind = isMetric(block) ? 'Metric' : NAMES.get(String(block.type)) ?? typeName(block.type);
  return `${kind} “${title ? shortLabel(title) : blockName(block, doc, fields)}”`;
}

/**
 * Each block, in order, whose words are still its template's starter words or whose link is still the starter link
 * of the same type and slot: "Action “Name this link” still says its starter words and links to example.com." Pass
 * the blocks readers see (a block they miss is named as such). Never throws.
 * @param {unknown} blocks @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @returns {{ blockId: string, alone: string, item: string, words: boolean }[]}
 */
export function starterNotes(blocks, doc, fields) {
  try {
    if (!Array.isArray(blocks)) return [];
    return blocks.filter(isRecord).flatMap((block) => {
      const words = keeps(block, WORD_SLOTS, (value) => value.trim());
      const link = keeps(block, LINK_SLOTS, normal) ? host(normal(String(block.href))) : '';
      if (!words && !link) return [];
      const name = named(block, doc, fields);
      const said = [words && 'says its starter words', link && `links to ${link}`].filter(Boolean).join(' and ');
      const item = link ? `${name} (${words ? 'also ' : ''}links to ${link})` : name;
      return [{ blockId: String(block.id), alone: `${name} still ${said}.`, item, words }];
    });
  } catch { return []; }
}

/**
 * The note's starter words: a sentence for each of up to three blocks, past that one sentence naming them all:
 * "5 blocks still have their starter words: Heading “Introduce your page”, …, Action “Name this link” (also links
 * to example.com)." @param {ReturnType<typeof starterNotes>} notes @returns {string}
 */
export function starterText(notes) {
  if (notes.length <= ALONE_MAX) return notes.map(({ alone }) => alone).join(' ');
  const what = notes.every(({ words }) => words) ? 'starter words' : 'starter words or link';
  const list = notes.map(({ item }) => item).join(', ');
  // A list that ends on quoted words with their own stop keeps that stop: “Write a paragraph.” not “….”.
  return `${notes.length} blocks still have their ${what}: ${list}${/[.!?]”$/.test(list) ? '' : '.'}`;
}
