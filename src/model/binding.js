/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').BindingSection} BindingSection */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./types.js').Finding} Finding */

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
  const parts = field.split('.');
  if (parts.every((part) => SEGMENT.test(part) && !UNSAFE.has(part))) return parts;
}

/** @param {unknown} value @returns {value is DocValues} */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Read data properties only. A prototype or an accessor never supplies field data. */
function ownValue(/** @type {unknown} */ record, /** @type {string} */ key) {
  const entry = isRecord(record) ? Object.getOwnPropertyDescriptor(record, key) : undefined;
  // An accessor's descriptor holds no own `value`: reading one would reach Object.prototype.
  return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
}

function readField(/** @type {DocValues} */ doc, /** @type {string[] | undefined} */ path) {
  if (!path) return;
  return path.reduce((value, key) => ownValue(value, key), /** @type {unknown} */ (doc));
}

/** @param {unknown} type @returns {type is FieldSchema['type']} */
export function isFieldType(type) {
  return typeof type === 'string' && FIELD_MODES.has(type);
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
    case 'portableDoc': return Array.isArray(ownValue(value, 'blocks'));
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    default: return false;
  }
}

/** Checks the attachment independently of the data currently stored at the path.
 * @param {BindingBlock} block @param {DocSchema} schema @param {string} path @returns {Finding | undefined}
 */
export function bindingFinding(block, schema, path) {
  const binding = block.binding;
  if (binding === undefined) return;
  if (!fieldPath(binding?.field))
    return { code: 'binding-path', path: `${path}.field`, message: 'a binding needs a safe field path' };
  const field = schema.fields.find((entry) => entry.name === binding.field);
  if (!field)
    return { code: 'binding-field', path: `${path}.field`, message: 'the binding field is absent from the schema' };
  const mode = FIELD_MODES.get(field.type);
  const allowed = BLOCK_MODES.get(block.type);
  if (!mode || (allowed && !allowed.includes(mode)) || (binding.mode !== undefined && binding.mode !== mode))
    return { code: 'binding-type', path, message: 'the field type and binding mode must fit the block' };
  if (binding.fallback !== undefined && typeof binding.fallback !== 'string')
    return { code: 'binding-fallback', path: `${path}.fallback`, message: 'the binding fallback must be a string' };
}

/** @param {BindingSection} section @param {DocValues} doc @param {DocSchema} schema @returns {Finding[]} */
export function validateBindings(section, doc, schema) {
  const findings = [];
  for (const [index, block] of section.blocks.entries()) {
    const path = `blocks[${index}].binding`;
    const invalid = bindingFinding(block, schema, path);
    if (invalid) {
      findings.push(invalid);
      continue;
    }
    if (!block.binding) continue;
    const field = schema.fields.find((entry) => entry.name === block.binding.field);
    const value = readField(doc, fieldPath(field.name));
    if (value != null && !acceptsFieldValue(field.type, value))
      findings.push({ code: 'binding-value', path, message: 'the stored field value has the wrong type' });
  }
  return findings;
}

function boundValue(/** @type {BindingBlock} */ block, /** @type {DocValues} */ doc) {
  const fallback = block.binding?.fallback;
  return readField(doc, fieldPath(block.binding?.field)) ?? (typeof fallback === 'string' ? fallback : undefined);
}

/** The live value, then the binding fallback, then the block's own content.
 * @param {BindingBlock} block @param {DocValues} doc @returns {unknown}
 */
export function resolveBlockValue(block, doc) {
  const live = boundValue(block, doc);
  if (live !== undefined) return live;
  const mode = block.binding?.mode ?? BLOCK_MODES.get(block.type)?.[0];
  if (block.type === 'heading') return block.heading ?? block.text ?? block.content;
  if (mode === 'media') return block.content ?? block.src ?? block.caption ?? block.text;
  if (mode === 'link') return block.href ?? block.content ?? block.text;
  if (mode === 'text') return block.text ?? block.content;
  return block.content ?? block.text;
}

/** Project into the block's content and any corresponding canvas slot, keeping its identity and arrangement.
 * @param {BindingBlock} block @param {DocValues} doc @returns {BindingBlock}
 */
export function projectBlock(block, doc) {
  const live = boundValue(block, doc);
  if (live === undefined) return block;
  const content = structuredClone(live);
  /** @type {BindingBlock} */ const next = { ...block, content };
  const modes = BLOCK_MODES.get(block.type === 'action' ? 'button' : block.type);
  const mode = block.binding?.mode ?? (modes?.length === 2 && typeof content !== 'string' ? 'rich' : modes?.[0]);
  if (mode === 'text' && typeof content === 'string') {
    next.text = content;
    if (block.type === 'heading') next.heading = content;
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

/** @template {BindingSection} S @param {S} section @param {DocValues} doc @returns {S} */
export function projectSectionWithDoc(section, doc) {
  return { ...section, blocks: section.blocks.map((block) => projectBlock(block, doc)) };
}
