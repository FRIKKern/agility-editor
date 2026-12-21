// A block's bound value for copy stress: the projection and the resolved value src/model/binding.js's projectBlock
// and resolveBlockValue give, worked out here on copy-stress-read.js's copies so no page code joins in. Built-ins are
// taken at load (copy-stress-own.js), every field is read as own data, every write is a define, so a planted
// prototype setter or a replaced Object or Array member changes no projection. The live value is copied as own data
// as projectBlock copies it (an undefined value is left out), each node charged to the call.
import { fieldPath } from '../model/binding.js';
import { bare, isList, isRecord, keysOf, list, num, own, put } from './copy-stress-own.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocValues} Values */
/** @typedef {(count: number, path: string) => void} Charge */

// The modes a block type takes, as binding.js's BLOCK_MODES lists them.
const MODES = bare();
MODES.heading = ['text'];
MODES.text = ['text', 'rich'];
MODES.paragraph = ['text', 'rich'];
MODES['rich-text'] = ['rich'];
MODES.image = ['media'];
MODES.figure = ['media'];
MODES.link = ['link'];
MODES.button = ['link'];

/** A record's own field; a list or any other value has none, as binding.js reads a doc. @param {unknown} value
 * @param {string} key */
const field = (value, key) => isRecord(value) ? own(value, key) : undefined;
/** @param {unknown} block */
const typeOf = (block) => typeof own(block, 'type') === 'string' ? /** @type {string} */ (own(block, 'type')) : '';
/** @param {string} type @returns {string[] | undefined} */
const modesOf = (type) => /** @type {string[] | undefined} */ (own(MODES, type));

/** The block's binding, or undefined when it has none. @param {unknown} block */
function bindingOf(block) {
  const binding = own(block, 'binding');
  if (binding === undefined) return undefined;
  const read = bare();
  read.field = own(binding, 'field');
  read.mode = own(binding, 'mode');
  read.fallback = own(binding, 'fallback');
  return read;
}

/** The live value at the binding's path in `doc`, else its string fallback. @param {Record<string, unknown> |
 * undefined} binding @param {unknown} doc */
function boundValue(binding, doc) {
  const path = fieldPath(own(binding, 'field')), fallback = own(binding, 'fallback');
  /** @type {unknown} */ let live;
  if (path) {
    live = doc;
    for (let i = 0; i < num(path, 'length'); i++) live = field(live, /** @type {string} */ (own(path, i)));
  }
  return live ?? (typeof fallback === 'string' ? fallback : undefined);
}

/** The live value's own data, an undefined value left out, each node charged. @param {unknown} value
 * @param {Charge} charge @param {string} path @returns {unknown} */
function copyLive(value, charge, path) {
  charge(1, path);
  if (value === null || typeof value !== 'object') return value;
  const listed = isList(value), keys = keysOf(value);
  /** @type {Record<string, unknown> | unknown[]} */ const copy = listed ? list() : {};
  for (let i = 0; i < keys.length; i++) {
    if (listed && keys[i] === 'length') continue;
    const kept = copyLive(own(value, keys[i]), charge, path);
    if (kept !== undefined) put(copy, keys[i], kept);
  }
  return copy;
}

/** The block with its live value in its content and matching slot, else the block itself.
 * @param {Block} block @param {unknown} doc @param {Charge} charge @param {string} path @returns {Block} */
function project(block, doc, charge, path) {
  const binding = bindingOf(block);
  const live = boundValue(binding, doc);
  if (live === undefined) return block;
  const content = copyLive(live, charge, path);
  /** @type {Record<string, unknown>} */ const next = { ...block, content };
  const type = typeOf(block), modes = modesOf(type === 'action' ? 'button' : type);
  const mode = own(binding, 'mode') ?? (modes && modes.length === 2 && typeof content !== 'string' ? 'rich'
    : modes ? modes[0] : undefined);
  if (mode === 'text' && typeof content === 'string') {
    put(next, 'text', content);
    if (type === 'heading') put(next, 'heading', content);
  } else if (mode === 'rich') {
    if (typeof content === 'string') put(next, 'text', content);
    else delete next.text;
  } else if (mode === 'media') {
    const src = typeof content === 'string' ? content : field(content, 'src'), alt = field(content, 'alt');
    if (typeof src === 'string') put(next, 'src', src);
    if (typeof alt === 'string') put(next, 'alt', alt);
  } else if (mode === 'link' && typeof content === 'string') {
    put(next, 'href', content);
  }
  return /** @type {Block} */ (next);
}

/** The live value, then the binding fallback, then the block's own content. @param {Block} block
 * @param {unknown} doc */
function resolve(block, doc) {
  const binding = bindingOf(block);
  const live = boundValue(binding, doc);
  if (live !== undefined) return live;
  const type = typeOf(block), modes = modesOf(type);
  const mode = own(binding, 'mode') ?? (modes ? modes[0] : undefined);
  /** @param {string} key */
  const at = (key) => own(block, key);
  if (type === 'heading') return at('heading') ?? at('text') ?? at('content');
  if (mode === 'media') return at('content') ?? at('src') ?? at('caption') ?? at('text');
  if (mode === 'link') return at('href') ?? at('content') ?? at('text');
  if (mode === 'text') return at('text') ?? at('content');
  return at('content') ?? at('text');
}

/** A block as one case sees it: projected from `doc`, from no doc (missing) or from empty values (empty), with the
 * value it resolves to. @param {Block} block @param {string | undefined} name @param {Values} doc
 * @param {Charge} charge @param {string} path @returns {{ block: Block, value?: unknown }} */
export function bindingProjection(block, name, doc, charge, path) {
  const result = /** @type {{ block: Block, value?: unknown }} */ (bare());
  const parts = fieldPath(own(own(block, 'binding'), 'field')), type = /** @type {string} */ (own(block, 'type'));
  result.block = block;
  if (!parts) return result;
  /** @type {unknown} */ let values = doc;
  if (name === 'missing') values = {};
  else if (name === 'empty') {
    values = '';
    for (let i = num(parts, 'length') - 1; i >= 0; i--) {
      /** @type {Record<string, unknown>} */ const next = {};
      put(next, /** @type {string} */ (own(parts, i)), values);
      values = next;
    }
  }
  const source = type === 'action' ? { ...block, type: 'button' } : block;
  result.block = { ...project(source, values, charge, path), type };
  result.value = resolve(source, values);
  return result;
}
