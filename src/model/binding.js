/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').BindingSection} BindingSection */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {ReturnType<typeof reader>} Reader */
/** @typedef {import('./binding-parts.js').ReadBinding} ReadBinding */

import { copyLive } from './binding-copy.js';
import {
  accepts, blockModes, blockType, checkBinding, fieldPath, finding, first, isRecord, pathOf, readBinding, readField,
  value,
} from './binding-parts.js';
import { push, put, reader } from './binding-read.js';

export { fieldPath, isFieldType, isRecord } from './binding-parts.js';

// Each export reads all its arguments through one reader of its own: every object once per call, as own data, with
// built-ins taken at load. A call whose input is over the reader's budget or depth stops on its own stop: the checks
// report it as a binding-input finding, and the readers give back no value or the input as it is.
// What is handed back (findings, projected blocks and sections) keeps Object.prototype, as before; nothing else does.
const apply = Reflect.apply, hasOwn = Object.hasOwn;

/** @param {FieldSchema['type']} type @param {unknown} live */
export function acceptsFieldValue(type, live) {
  const read = reader();
  try {
    read.visit(0);
    return accepts(read, type, live, 0);
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return false;
  }
}

/** Checks the attachment independently of the data currently stored at the path.
 * @param {BindingBlock} block @param {DocSchema} schema @param {string} path @returns {Finding | undefined} */
export function bindingFinding(block, schema, path) {
  const read = reader(), base = pathOf(path);
  try {
    return checkBinding(read, read.record(block, 0), schema, base, 0).finding;
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return finding('binding-input', base, read.why());
  }
}

/** A section whose blocks cannot be read as a list has no bindings to check here; validateSection refuses it.
 * @param {BindingSection} section @param {DocValues} doc @param {DocSchema} schema @returns {Finding[]} */
export function validateBindings(section, doc, schema) {
  const read = reader();
  /** @type {Finding[]} */ const findings = [];
  try {
    const blocks = read.list(value(read.record(section, 0), 'blocks'), 1);
    for (let i = 0; blocks !== null && i < blocks.keys.length; i++) {
      const path = `blocks[${i}].binding`;
      const block = read.record(blocks.values[blocks.keys[i]], 2);
      const { finding: found, parts, type } = checkBinding(read, block, schema, path, 2);
      if (found) push(findings, found);
      if (found || !type || !parts) continue;
      const live = readField(read, doc, parts);
      if (live != null && !accepts(read, /** @type {FieldSchema['type']} */ (type), live, parts.length))
        push(findings, finding('binding-value', path, 'the stored field value has the wrong type'));
    }
    return findings;
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return [finding('binding-input', 'blocks', read.why())];
  }
}

/** @param {Reader} read @param {ReadBinding | undefined} binding @param {unknown} doc */
function boundValue(read, binding, doc) {
  const fallback = binding?.fallback;
  return readField(read, doc, fieldPath(binding?.field)) ?? (typeof fallback === 'string' ? fallback : undefined);
}

/** The live value, then the binding fallback, then the block's own content.
 * @param {BindingBlock} block @param {DocValues} doc @returns {unknown} */
export function resolveBlockValue(block, doc) {
  const read = reader();
  try {
    const data = read.record(block, 0), binding = readBinding(read, data, 0);
    const live = boundValue(read, binding, doc);
    if (live !== undefined) return live;
    const type = blockType(data);
    const own = (/** @type {string} */ key) => value(data, key);
    const mode = binding?.mode ?? first(blockModes(type));
    if (type === 'heading') return own('heading') ?? own('text') ?? own('content');
    if (mode === 'media') return own('content') ?? own('src') ?? own('caption') ?? own('text');
    if (mode === 'link') return own('href') ?? own('content') ?? own('text');
    if (mode === 'text') return own('text') ?? own('content');
    return own('content') ?? own('text');
  } catch (error) {
    if (!read.stopped(error)) throw error;
  }
}

/** The value our own copy holds at `key`, never one a prototype supplies. @param {unknown} copy @param {string} key */
const mine = (copy, key) => isRecord(copy) && apply(hasOwn, undefined, [copy, key]) ? copy[key] : undefined;

/** One block projected through the call's reader, at `depth`. @param {Reader} read @param {unknown} block
 * @param {unknown} doc @param {number} depth @param {boolean} display @returns {unknown} */
function project(read, block, doc, depth, display) {
  const data = read.record(block, depth);
  const binding = readBinding(read, data, depth);
  const live = boundValue(read, binding, doc);
  if (live === undefined || data === null) return block;
  const content = copyLive(read, live, fieldPath(binding?.field)?.length ?? 0);
  if (content === undefined) return block;
  /** @type {Record<string, unknown>} */ const next = {};
  for (let i = 0; i < data.keys.length; i++) put(next, data.keys[i], data.values[data.keys[i]]);
  put(next, 'content', content);
  const type = blockType(data);
  const modes = blockModes(type === 'action' ? 'button' : type);
  const mode = binding?.mode ?? (modes.length === 2 && typeof content !== 'string' ? 'rich' : first(modes));
  // Only readers need the digits in text. A projection used to detach a field must keep the block's own words.
  if (display && (type === 'counter' || type === 'field-bound') && typeof content === 'number'
    && (mode === 'value' || mode === undefined)) put(next, 'text', `${content}`);
  if (mode === 'text' && typeof content === 'string') {
    put(next, 'text', content);
    if (type === 'heading') put(next, 'heading', content);
  } else if (mode === 'rich') {
    if (typeof content === 'string') put(next, 'text', content);
    else delete next.text;
  } else if (mode === 'media') {
    const src = typeof content === 'string' ? content : mine(content, 'src'), alt = mine(content, 'alt');
    if (typeof src === 'string') put(next, 'src', src);
    if (typeof alt === 'string') put(next, 'alt', alt);
  } else if (mode === 'link' && typeof content === 'string') {
    put(next, 'href', content);
  }
  return next;
}

/** Project into the block's content and any corresponding canvas slot, keeping its identity and arrangement. The
 * block's own data is read once and no accessor runs; a live value is copied as own data, and what of it cannot be
 * read is left out. @param {BindingBlock} block @param {DocValues} doc @param {boolean} [display]
 * @returns {BindingBlock} */
export function projectBlock(block, doc, display = false) {
  const read = reader();
  try {
    return /** @type {BindingBlock} */ (project(read, block, doc, 0, display));
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return block;
  }
}

/** Each own block projected; a section or blocks that cannot be read as data come back as they are.
 * @template {BindingSection} S @param {S} section @param {DocValues} doc @returns {S} */
export function projectSectionWithDoc(section, doc) {
  const read = reader();
  try {
    const data = read.record(section, 0), list = read.list(value(data, 'blocks'), 1);
    if (data === null || list === null) return section;
    /** @type {unknown[]} */ const blocks = [];
    for (let i = 0; i < list.keys.length; i++) push(blocks, project(read, list.values[list.keys[i]], doc, 2, true));
    /** @type {Record<string, unknown>} */ const next = {};
    for (let i = 0; i < data.keys.length; i++) put(next, data.keys[i], data.values[data.keys[i]]);
    put(next, 'blocks', blocks);
    return /** @type {S} */ (next);
  } catch (error) {
    if (!read.stopped(error)) throw error;
    return section;
  }
}
