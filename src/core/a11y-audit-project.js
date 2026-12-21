// A block as the audit sees it once its binding's live value is shown, as binding.js projectBlock shows it, but built
// only from the audit's own copies (a11y-audit-read.js) on built-ins taken at load: the projected block is a record
// with no prototype, written by definition, so no Object.prototype setter or getter runs, and no live Array, Map or
// Object member is called.
import { fieldPath } from '../model/binding.js';
import { field, put } from './a11y-audit-read.js';

/** @typedef {Record<string, unknown>} Rec */

const apply = Reflect.apply, hasOwn = Object.hasOwn, ownKeys = Reflect.ownKeys, remove = Reflect.deleteProperty;
/** @type {Record<string, string[]>} */
const BLOCK_MODES = { __proto__: null, heading: ['text'], text: ['text', 'rich'], paragraph: ['text', 'rich'],
  'rich-text': ['rich'], image: ['media'], figure: ['media'], link: ['link'], button: ['link'] };

/** The modes a block type takes, or undefined. @param {string} type */
const modesOf = (type) => apply(hasOwn, undefined, [BLOCK_MODES, type]) ? BLOCK_MODES[type] : undefined;

/** The copied root's value at a field path, each step an own value of a record. @param {Rec} root
 * @param {unknown} key */
function readField(root, key) {
  const parts = fieldPath(key);
  if (!parts) return;
  /** @type {unknown} */ let value = root;
  for (let i = 0; i < parts.length; i += 1) value = field(value, parts[i]);
  return value;
}

/** The copied block with its bound value shown: content, and the text, heading, src, alt or href its mode fills.
 * A block with no binding, or none with a value, is itself. @param {Rec} block @param {Rec} root @returns {Rec} */
export function projectCopy(block, root) {
  if (block.binding === undefined) return block;
  const binding = block.binding, fallback = field(binding, 'fallback');
  const live = readField(root, field(binding, 'field')) ?? (typeof fallback === 'string' ? fallback : undefined);
  if (live === undefined || typeof live === 'function' || typeof live === 'symbol') return block;
  const content = live;
  /** @type {Rec} */ const next = { __proto__: null };
  const keys = apply(ownKeys, undefined, [block]);
  for (let i = 0; i < keys.length; i += 1) {
    const key = /** @type {string} */ (keys[i]);
    put(next, key, block[key]);
  }
  put(next, 'content', content);
  const type = typeof block.type === 'string' ? block.type : '';
  const modes = modesOf(type === 'action' ? 'button' : type);
  const mode = field(binding, 'mode')
    ?? (modes?.length === 2 && typeof content !== 'string' ? 'rich' : modes?.[0]);
  if (mode === 'text' && typeof content === 'string') {
    put(next, 'text', content);
    if (type === 'heading') put(next, 'heading', content);
  } else if (mode === 'rich') {
    if (typeof content === 'string') put(next, 'text', content);
    else apply(remove, undefined, [next, 'text']);
  } else if (mode === 'media') {
    const src = typeof content === 'string' ? content : field(content, 'src');
    const alt = field(content, 'alt');
    if (typeof src === 'string') put(next, 'src', src);
    if (typeof alt === 'string') put(next, 'alt', alt);
  } else if (mode === 'link' && typeof content === 'string') {
    put(next, 'href', content);
  }
  return next;
}
