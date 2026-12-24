// What a block keeps when it stops being filled from a field: what it showed is then its own. Whether the field showed
// anything there is asked of the page first (../canvas/field-drawn.js).
import { projectBlock } from '../model/binding.js';
import { isActionHref, isImageSrc } from './patch-url.js';

/** Everything a field can fill in a block, as `projectBlock` writes it. */
export const FILLED = ['text', 'content', 'heading', 'src', 'alt', 'href'];
/** The blocks whose binding needs no mode to fill an address. @type {Record<string, string | undefined>} */
const MODES = { figure: 'media', image: 'media', link: 'link', button: 'link', action: 'link' };
/** Blocks that take an address in their `content`, or words. */
const PLACES = new Set(['img', 'media', 'video', 'audio', 'embed', 'file']);
/** Words can have a colon too, as in "NB:important". */
const ADDRESS = new RegExp('^[\\s\\p{Cc}]*(?:(?:javascript|vbscript|data|blob|file|filesystem|about|https?|ftp|wss?):'
  + '|(?:[a-z][a-z\\d+.-]*:)?//)\\S', 'iu');

/** Whether `value` is an address, or a picture without one, that no edit may write. @param {any} value
 * @param {string} type of the block */
function refused(value, type) {
  if (typeof value === 'string') return PLACES.has(type) && ADDRESS.test(value.replace(/[\t\n\r]/g, ''))
    && !isImageSrc(value) && !isActionHref(value);
  const picture = 'src' in value || 'alt' in value || (value.type ?? value._type) === 'image';
  return picture && !value.blocks && !isImageSrc(value.src);
}

/**
 * The block's `FILLED` slots with the field's value in them; a slot left out is one the block then doesn't have. Null
 * for no value, or an address no edit may write, so that what the block has itself comes back. Plain words go in the
 * block's own slot alone, if it has one: a copy in `content` would be left behind by the next edit.
 * @param {import('../model/binding.js').BindingBlock} block @param {import('../model/binding.js').DocValues} [values]
 * @returns {Record<string, unknown> | null}
 */
export function keptValue(block, values = {}) {
  const shown = projectBlock(block, values), plain = typeof shown.content === 'string';
  const content = /** @type {any} */ (shown.content), mode = block.binding?.mode ?? MODES[block.type];
  if (shown === block || !(plain || (content && typeof content === 'object'))) return null;
  if (mode === 'media' ? !isImageSrc(plain ? content : content.src)
    : mode === 'link' ? !isActionHref(content) : refused(content, block.type)) return null;
  /** @type {Record<string, unknown>} */ const kept = {};
  for (const slot of FILLED) if (Object.hasOwn(shown, slot)) kept[slot] = shown[slot];
  if (plain && (shown.text === content || MODES[block.type])) {
    // A link's words may stand in its `content`: the field filled only where it leads.
    if (mode === 'link' && Object.hasOwn(block, 'content')) kept.content = block.content;
    else delete kept.content;
  }
  return kept;
}
