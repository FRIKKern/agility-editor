// The binding rules field-suggest.js needs, on copies already read as own data and with built-ins taken at load: which
// mode a field binds in on a block type, whether a value fits a field type, and the value a binding would show. They
// follow model/binding.js (bindingFinding, acceptsFieldValue, resolveBlockValue) for such copies, without calling its
// helpers, which look some String, Array, Map and Object members up live.
import { fieldPath } from '../model/binding.js';
import { isList, isRecord, owns, record } from './field-suggest-read.js';
import { matches, trimmed } from './field-suggest-text.js';

/** @typedef {Record<string, unknown>} Rec */

const isFinite = Number.isFinite, canParse = URL.canParse;
// Our own tables, with no prototype: a type the caller names never reaches Object.prototype.
/** @type {Record<string, string>} */
const FIELD_MODES = { __proto__: null, string: 'text', text: 'text', portableDoc: 'rich', image: 'media',
  url: 'link', boolean: 'value', number: 'value' };
/** @type {Record<string, string[]>} */
const BLOCK_MODES = { __proto__: null, heading: ['text'], text: ['text', 'rich'], paragraph: ['text', 'rich'],
  'rich-text': ['rich'], image: ['media'], figure: ['media'], link: ['link'], button: ['link'] };
const SPACE = /[\s\\]/, RELATIVE = /^(?:\/|#|\?|\.\.?\/)/, ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {Record<string, unknown>} table @param {unknown} key */
const entry = (table, key) => typeof key === 'string' && owns(table, key) ? table[key] : undefined;

/** Whether a field named `name` of `type` binds in `mode` on a block of `blockType`, as bindingFinding finds no fault.
 * @param {unknown} name @param {unknown} type @param {unknown} blockType @param {unknown} mode */
export function fits(name, type, blockType, mode) {
  const fieldMode = entry(FIELD_MODES, type), allowed = /** @type {string[] | undefined} */ (
    entry(BLOCK_MODES, blockType));
  if (!fieldPath(name) || fieldMode === undefined || mode !== fieldMode) return false;
  for (let i = 0; allowed !== undefined && i < allowed.length; i++) if (allowed[i] === mode) return true;
  return allowed === undefined;
}

/** @param {unknown} value */
function isUrl(value) {
  return typeof value === 'string' && trimmed(value) === value && !matches(SPACE, value)
    && (matches(RELATIVE, value) || (matches(ABSOLUTE, value) && canParse(value)));
}

/** Whether a copied value fits a field type, as acceptsFieldValue says. @param {unknown} type @param {unknown} value */
export function accepts(type, value) {
  switch (type) {
    case 'string':
    case 'text': return typeof value === 'string';
    case 'url': return isUrl(value);
    case 'image': {
      const src = typeof value === 'string' ? value : record(value).src, alt = record(value).alt;
      return typeof src === 'string' && trimmed(src).length > 0 && (alt === undefined || typeof alt === 'string');
    }
    case 'portableDoc': return isList(record(value).blocks);
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && isFinite(value);
    default: return false;
  }
}

/** The copied doc's value at a field path, own data only; null reads as none, as `??` does in boundValue.
 * @param {Rec} doc @param {unknown} name */
export function live(doc, name) {
  const parts = fieldPath(name);
  if (!parts) return;
  /** @type {unknown} */ let value = doc;
  for (let i = 0; i < parts.length; i++) {
    value = isRecord(value) && owns(value, parts[i]) ? value[parts[i]] : undefined;
  }
  return value ?? undefined;
}

/** What a copied block bound to `name` in `mode` would show, as resolveBlockValue says: the live value unless it is
 * null or undefined, then the block's own content.
 * @param {Rec} block @param {unknown} name @param {unknown} mode @param {Rec} doc */
export function resolved(block, name, mode, doc) {
  const value = live(doc, name);
  if (value !== undefined) return value;
  if (block.type === 'heading') return block.heading ?? block.text ?? block.content;
  if (mode === 'media') return block.content ?? block.src ?? block.caption ?? block.text;
  if (mode === 'link') return block.href ?? block.content ?? block.text;
  if (mode === 'text') return block.text ?? block.content;
  return block.content ?? block.text;
}

/** The block's own text copy, or '' for rich content and anything that is no string. @param {Rec} block */
export function localCopy(block) {
  if (accepts('portableDoc', block.content)) return '';
  const value = resolved(block, 'copy', 'text', record(undefined));
  return typeof value === 'string' ? value : '';
}
