// The words and link a block palette template starts with, read from the catalogue so the two never drift. A block
// that still carries them publishes as inserted; the Web proof names it in a note of its own and hides nothing.
import { isRecord } from '../model/binding.js';
import { blockName } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { COMPOSITIONS } from './block-template-catalog.js';

/** The slots a template fills with words for the author to replace: never its type, tone, kind or level. */
const WORD_SLOTS = ['heading', 'text', 'title', 'label', 'caption', 'attribution', 'alt', 'items'];

/** @type {Map<string, Set<string>>} each block type's starter words, by `type slot` */
const WORDS = new Map();
/** @type {Set<string>} */
const LINKS = new Set();
for (const { members } of COMPOSITIONS) {
  for (const { block } of members) {
    const record = /** @type {Record<string, unknown>} */ (block);
    if (typeof record.href === 'string') LINKS.add(record.href);
    for (const slot of WORD_SLOTS) {
      const words = [record[slot]].flat().filter((value) => typeof value === 'string');
      const key = `${block.type} ${slot}`;
      if (words.length) WORDS.set(key, new Set([...(WORDS.get(key) ?? []), ...words]));
    }
  }
}

/** Whether any of the block's words are still starter words for its type. @param {Record<string, unknown>} block */
function hasStarterWords(block) {
  return WORD_SLOTS.some((slot) => {
    const starters = WORDS.get(`${block.type} ${slot}`);
    return starters && [block[slot]].flat().some((value) => typeof value === 'string' && starters.has(value.trim()));
  });
}

/** @param {string} href */
function host(href) {
  try { return new URL(href).hostname; } catch { return href; }
}

/**
 * One sentence for each block, in order, whose words are still its template's starter words or whose link is still a
 * template's starter link: "Action “Learn more” still says its starter words and links to example.com." Pass the
 * blocks readers see (a block they miss is named as such). Never throws.
 * @param {unknown} blocks @param {import('../model/binding.js').DocValues} [doc]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {{ blockId: string, alone: string }[]}
 */
export function starterNotes(blocks, doc, fields) {
  try {
    if (!Array.isArray(blocks)) return [];
    return blocks.filter(isRecord).flatMap((block) => {
      const words = hasStarterWords(block);
      const link = typeof block.href === 'string' && LINKS.has(block.href.trim()) ? host(block.href.trim()) : '';
      if (!words && !link) return [];
      const said = [words && 'says its starter words', link && `links to ${link}`].filter(Boolean).join(' and ');
      const alone = `${typeName(block.type)} “${blockName(block, doc, fields)}” still ${said}.`;
      return [{ blockId: String(block.id), alone }];
    });
  } catch { return []; }
}
