// What field-create.js infers from a block's own data, already copied: the field type, the seed value, the label and
// a free key. It reads only null-prototype copies and its own constants, with every built-in it calls taken at load.
import { acceptsFieldValue, fieldPath, isRecord } from '../model/binding.js';

const SavedReflect = Reflect, SavedString = String, SavedNumber = Number, SavedMap = Map, SavedSet = Set;
const apply = SavedReflect.apply, construct = SavedReflect.construct;
const trim = SavedString.prototype.trim, lower = SavedString.prototype.toLowerCase;
const normalize = SavedString.prototype.normalize, codeAt = SavedString.prototype.codePointAt;
const fromCode = SavedString.fromCodePoint, exec = RegExp.prototype.exec, SavedURL = URL, canParse = SavedURL.canParse;
const mapGet = SavedMap.prototype.get, setHas = SavedSet.prototype.has;

/** @typedef {'text' | 'rich-text' | 'url' | 'media' | 'number' | 'boolean'} CanvasFieldType */

const PREFERRED = construct(SavedMap, [/** @type {[string, CanvasFieldType][]} */ ([
  ['heading', 'text'], ['rich-text', 'rich-text'], ['image', 'media'], ['figure', 'media'],
  ['button', 'url'], ['link', 'url'], ['action', 'url'], ['url', 'url'],
  ['counter', 'number'], ['number', 'number'], ['toggle', 'boolean'], ['boolean', 'boolean'],
])]);
const PROSE = construct(SavedSet, [['text', 'paragraph', 'quote', 'callout']]);
const KINDS = construct(SavedSet, [['text', 'rich-text', 'url', 'media', 'number', 'boolean']]);
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i, BOOLEAN = /^(true|false)$/i, MARK = /^\p{Mark}$/u;
const SPACE = /[\s\\]/, RELATIVE = /^(?:\/|#|\?|\.\.?\/)/, ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** A link the url field takes, judged as the model does, on built-ins taken at load. @param {unknown} value */
function isUrl(value) {
  return typeof value === 'string' && apply(trim, value, []) === value && !matches(SPACE, value)
    && (matches(RELATIVE, value) || (matches(ABSOLUTE, value) && apply(canParse, SavedURL, [value])));
}

/** Whether a field of `type` takes `value`; a url is checked here. @param {string} type @param {unknown} value */
export const accepts = (type, value) => type === 'url' ? isUrl(value)
  : acceptsFieldValue(/** @type {'text'} */ (type), value);

/** @param {unknown} type @returns {CanvasFieldType | undefined} */
const preferred = (type) => apply(mapGet, PREFERRED, [type]);
/** @param {unknown} type */
const prose = (type) => apply(setHas, PROSE, [type]);

/** @param {Record<string, unknown>} block @param {CanvasFieldType} type @param {unknown} current */
function valueFor(block, type, current) {
  if (type === 'media') {
    const value = block.content ?? block.src ?? block.value;
    const alt = block.alt;
    if (isRecord(value) || typeof alt !== 'string') return value;
    return { __proto__: null, src: value, alt };
  }
  if (type === 'url') return block.href ?? block.content ?? block.value ?? (preferred(block.type) === 'url' ? undefined
    : current);
  if (type === 'text' && acceptsFieldValue('portableDoc', current)) return block.text;
  if (type === 'rich-text' && typeof current === 'string')
    return { __proto__: null, blocks: [{ __proto__: null, type: 'text', text: current }] };
  if (typeof current === 'string') {
    const text = apply(trim, current, []);
    if (type === 'number' && matches(NUMBER, text)) return SavedNumber(text);
    if (type === 'boolean' && matches(BOOLEAN, text)) return apply(lower, text, []) === 'true';
  }
  return current;
}

/** @param {Record<string, unknown>} block @param {unknown} value @returns {CanvasFieldType} */
function inferType(block, value) {
  const chosen = preferred(block.type);
  if (chosen) return chosen;
  if (acceptsFieldValue('portableDoc', value)) return 'rich-text';
  if (prose(block.type)) return 'text';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (acceptsFieldValue('image', block.src) || (isRecord(value) && acceptsFieldValue('image', value))) return 'media';
  if (block.href !== undefined || isUrl(value)) return 'url';
  return 'text';
}

/** The field type (the asked one, else inferred) and its seed value. @param {Record<string, unknown>} block
 * @param {unknown} canvasValue @param {unknown} asked */
export function seedFor(block, canvasValue, asked) {
  const content = block.content;
  const plain = prose(block.type) && !acceptsFieldValue('portableDoc', content);
  const current = plain || block.type === 'heading' ? canvasValue : content ?? block.value ?? canvasValue;
  const type = asked === undefined ? inferType(block, current) : asked;
  if (typeof type !== 'string' || !apply(setHas, KINDS, [type]))
    return { __proto__: null, type, value: undefined };
  return { __proto__: null, type, value: valueFor(block, /** @type {CanvasFieldType} */ (type), current) };
}

/** The label a block suggests, else its type. @param {Record<string, unknown>} block @param {unknown} value
 * @param {string} type */
export function labelText(block, value, type) {
  const alt = isRecord(value) ? value.alt : undefined;
  const labels = [block.label, block.title, block.name, block.heading, block.text, alt, block.caption,
    type === 'text' ? value : undefined];
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    if (typeof label === 'string' && apply(trim, label, [])) return apply(trim, label, []);
  }
  return /** @type {string} */ (block.type);
}

/** Lowercase ASCII letters and digits, every other run one underscore, marks dropped. @param {string} label */
function slugOf(label) {
  const text = apply(normalize, label, ['NFKD']);
  let bare = '';
  for (let i = 0; i < text.length;) {
    const point = /** @type {number} */ (apply(codeAt, text, [i])), char = fromCode(point);
    i += char.length;
    if (!matches(MARK, char)) bare += char;
  }
  const low = apply(lower, bare, []);
  let slug = '', gap = false;
  for (let i = 0; i < low.length; i++) {
    const char = low[i];
    if ((char >= 'a' && char <= 'z') || (char >= '0' && char <= '9')) {
      if (gap && slug) slug += '_';
      gap = false;
      slug += char;
    } else gap = true;
  }
  return slug;
}

/** A safe key from the label that `occupied` does not hold. @param {string} label @param {Set<unknown>} occupied */
export function keyFor(label, occupied) {
  const slug = slugOf(label);
  const digit = slug.length > 0 && slug[0] >= '0' && slug[0] <= '9';
  const base = !slug ? 'field' : digit || !fieldPath(slug) ? `field_${slug}` : slug;
  let key = base;
  for (let n = 2; apply(setHas, occupied, [key]); n++) key = `${base}_${n}`;
  return key;
}
