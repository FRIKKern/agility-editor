/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').BindingSection} BindingSection */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {{ field: unknown, mode: unknown, fallback: unknown }} ReadBinding */

import { copyOwn, isList, ownData, ownItems } from './own-data.js';

// A field path is checked with builtins taken at load, so a page that replaces a String, Array, RegExp, Set or Map
// member cannot make an unsafe path pass or a safe one fail.
const apply = Reflect.apply, define = Object.defineProperty;
const exec = RegExp.prototype.exec, indexOf = String.prototype.indexOf, slice = String.prototype.slice;
const setHas = Set.prototype.has, mapHas = Map.prototype.has;
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const FIELD_MODES = new Map([
  ['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value'],
]);
const BLOCK_MODES = new Map([
  ['heading', ['text']], ['text', ['text', 'rich']], ['paragraph', ['text', 'rich']],
  ['rich-text', ['rich']], ['image', ['media']], ['figure', ['media']], ['link', ['link']], ['button', ['link']],
]);

/** @param {unknown} field @returns {string[] | undefined} */
export function fieldPath(field) {
  if (typeof field !== 'string') return;
  /** @type {string[]} */ const parts = [];
  for (let from = 0; ;) {
    const dot = apply(indexOf, field, ['.', from]);
    const part = apply(slice, field, [from, dot < 0 ? field.length : dot]);
    if (apply(exec, SEGMENT, [part]) === null || apply(setHas, UNSAFE, [part])) return;
    // Defined, not assigned, so an index setter on Array.prototype never sees a part.
    define(parts, parts.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value: part, enumerable: true,
      writable: true, configurable: true }));
    if (dot < 0) return parts;
    from = dot + 1;
  }
}

/** A revoked proxy, on which Array.isArray throws, is no record.
 * @param {unknown} value @returns {value is DocValues} */
export function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

/** The own property descriptor; a revoked proxy, or a trap that throws, reads as one that holds no value. */
function ownEntry(/** @type {unknown} */ record, /** @type {string} */ key) {
  try {
    return isRecord(record) ? Object.getOwnPropertyDescriptor(record, key) : undefined;
  } catch {
    return {};
  }
}

/** Read data properties only. A prototype, an accessor or a hostile proxy never supplies field data. */
function ownValue(/** @type {unknown} */ record, /** @type {string} */ key) {
  const entry = ownEntry(record, key);
  // An accessor's descriptor holds no own `value`: reading one would reach Object.prototype.
  return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
}

function readField(/** @type {DocValues} */ doc, /** @type {string[] | undefined} */ path) {
  if (!path) return;
  return path.reduce((value, key) => ownValue(value, key), /** @type {unknown} */ (doc));
}

/** The binding in a block's own data, each part read once; undefined when the block has none. A binding there that
 * cannot be read as data, or a block a trap makes unreadable, has no parts, so its path is refused.
 * @param {Record<string, unknown> | null} block the block's own data @returns {ReadBinding | undefined}
 */
function readBinding(block) {
  if (block && block.binding === undefined) return;
  const binding = block && ownData(block.binding);
  return { field: binding?.field, mode: binding?.mode, fallback: binding?.fallback };
}

/** The schema field named exactly `name`, its type read once; none when the schema cannot be read.
 * @param {DocSchema} schema @param {string} name @returns {{ type: unknown } | undefined}
 */
function schemaField(schema, name) {
  for (const [, entry] of ownItems(ownValue(schema, 'fields'))) {
    const field = ownData(entry);
    if (field?.name === name) return { type: field.type };
  }
}

/** The type in a block's own data: the only one its modes are looked up by.
 * @param {Record<string, unknown> | null} block */
function blockType(block) {
  return typeof block?.type === 'string' ? block.type : '';
}

/** @param {unknown} type @returns {type is FieldSchema['type']} */
export function isFieldType(type) {
  return typeof type === 'string' && apply(mapHas, FIELD_MODES, [type]);
}

/** @param {unknown} value */
function isUrl(value) {
  return typeof value === 'string' && value.trim() === value && !/[\s\\]/.test(value)
    && (/^(?:\/|#|\?|\.\.?\/)/.test(value) || (/^(?:https?:\/\/|mailto:|tel:)/i.test(value) && URL.canParse(value)));
}

/** @param {FieldSchema['type']} type @param {unknown} value */
export function acceptsFieldValue(type, value) {
  switch (type) {
    case 'string':
    case 'text': return typeof value === 'string';
    case 'url': return isUrl(value);
    case 'image': {
      const src = typeof value === 'string' ? value : ownValue(value, 'src');
      const alt = ownValue(value, 'alt');
      return typeof src === 'string' && src.trim().length > 0 && (alt === undefined || typeof alt === 'string');
    }
    case 'portableDoc': return isList(ownValue(value, 'blocks'));
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    default: return false;
  }
}

/** The finding, or the path and type of a binding that fits; all three are always the result's own.
 * @param {Record<string, unknown> | null} block the block's own data @param {DocSchema} schema @param {string} path
 * @returns {{ finding: Finding | undefined, parts: string[] | undefined, type: FieldSchema['type'] | undefined }}
 */
function checkBinding(block, schema, path) {
  const found = (/** @type {Finding | undefined} */ finding) => ({ finding, parts: undefined, type: undefined });
  const binding = readBinding(block);
  if (!binding) return found(undefined);
  const parts = fieldPath(binding.field);
  const at = `${path}.field`;
  if (!parts) return found({ code: 'binding-path', path: at, message: 'a binding needs a safe field path' });
  const field = schemaField(schema, parts.join('.'));
  if (!field) return found({ code: 'binding-field', path: at, message: 'the binding field is absent from the schema' });
  const type = isFieldType(field.type) ? field.type : undefined;
  const mode = type && FIELD_MODES.get(type);
  const allowed = BLOCK_MODES.get(blockType(block));
  if (!type || !mode || (allowed && !allowed.includes(mode)) || (binding.mode !== undefined && binding.mode !== mode))
    return found({ code: 'binding-type', path, message: 'the field type and binding mode must fit the block' });
  if (binding.fallback !== undefined && typeof binding.fallback !== 'string') {
    const message = 'the binding fallback must be a string';
    return found({ code: 'binding-fallback', path: `${path}.fallback`, message });
  }
  return { finding: undefined, parts, type };
}

/** Checks the attachment independently of the data currently stored at the path.
 * @param {BindingBlock} block @param {DocSchema} schema @param {string} path @returns {Finding | undefined}
 */
export function bindingFinding(block, schema, path) {
  return checkBinding(ownData(block), schema, path).finding;
}

/** A section whose blocks cannot be read as a list has no bindings to check here; validateSection refuses it.
 * @param {BindingSection} section @param {DocValues} doc @param {DocSchema} schema @returns {Finding[]}
 */
export function validateBindings(section, doc, schema) {
  const findings = [];
  for (const [index, block] of ownItems(ownValue(section, 'blocks'))) {
    const path = `blocks[${index}].binding`;
    const { finding, parts, type } = checkBinding(ownData(block), schema, path);
    if (finding) {
      findings.push(finding);
      continue;
    }
    if (!type) continue;
    const value = readField(doc, parts);
    if (value != null && !acceptsFieldValue(type, value))
      findings.push({ code: 'binding-value', path, message: 'the stored field value has the wrong type' });
  }
  return findings;
}

function boundValue(/** @type {ReadBinding | undefined} */ binding, /** @type {DocValues} */ doc) {
  const fallback = binding?.fallback;
  return readField(doc, fieldPath(binding?.field)) ?? (typeof fallback === 'string' ? fallback : undefined);
}

/** The live value, then the binding fallback, then the block's own content.
 * @param {BindingBlock} block @param {DocValues} doc @returns {unknown}
 */
export function resolveBlockValue(block, doc) {
  const data = ownData(block);
  const binding = readBinding(data);
  const live = boundValue(binding, doc);
  if (live !== undefined) return live;
  const type = blockType(data);
  const own = (/** @type {string} */ key) => data?.[key];
  const mode = binding?.mode ?? BLOCK_MODES.get(type)?.[0];
  if (type === 'heading') return own('heading') ?? own('text') ?? own('content');
  if (mode === 'media') return own('content') ?? own('src') ?? own('caption') ?? own('text');
  if (mode === 'link') return own('href') ?? own('content') ?? own('text');
  if (mode === 'text') return own('text') ?? own('content');
  return own('content') ?? own('text');
}

/** Project into the block's content and any corresponding canvas slot, keeping its identity and arrangement. The
 * block's own data is read once and no accessor runs; a live value is copied as own data, and what of it cannot be
 * read is left out. @param {BindingBlock} block @param {DocValues} doc @returns {BindingBlock}
 */
export function projectBlock(block, doc) {
  const data = ownData(block);
  const binding = readBinding(data);
  const live = boundValue(binding, doc);
  if (live === undefined || !data) return block;
  let content;
  try {
    content = copyOwn(live);
  } catch { /* nested past the stack: no copy */ }
  if (content === undefined) return block;
  /** @type {BindingBlock} */ const next = /** @type {any} */ ({ ...data, content });
  const type = blockType(data);
  const modes = BLOCK_MODES.get(type === 'action' ? 'button' : type);
  const mode = binding?.mode ?? (modes?.length === 2 && typeof content !== 'string' ? 'rich' : modes?.[0]);
  if (mode === 'text' && typeof content === 'string') {
    next.text = content;
    if (type === 'heading') next.heading = content;
  } else if (mode === 'rich') {
    if (typeof content === 'string') next.text = content;
    else delete next.text;
  } else if (mode === 'media') {
    const src = typeof content === 'string' ? content : ownValue(content, 'src');
    const alt = ownValue(content, 'alt');
    if (typeof src === 'string') next.src = src;
    if (typeof alt === 'string') next.alt = alt;
  } else if (mode === 'link' && typeof content === 'string') {
    next.href = content;
  }
  return next;
}

/** Each own block projected; a section or blocks that cannot be read as data come back as they are.
 * @template {BindingSection} S @param {S} section @param {DocValues} doc @returns {S}
 */
export function projectSectionWithDoc(section, doc) {
  const data = ownData(section);
  if (!data || !isList(data.blocks)) return section;
  /** @type {BindingBlock[]} */ const blocks = [];
  for (const [index, block] of ownItems(data.blocks)) blocks[index] = projectBlock(/** @type {any} */ (block), doc);
  return /** @type {S} */ ({ ...data, blocks });
}
