/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').BindingSection} BindingSection */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {{ field: unknown, mode: unknown, fallback: unknown }} ReadBinding */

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

/** The block's own binding, each part read once from its own data; undefined when the block has none. A binding that
 * is there but cannot be read as data has no parts, so its path is refused.
 * @param {unknown} block @returns {ReadBinding | undefined}
 */
function readBinding(block) {
  const entry = ownEntry(block, 'binding');
  const binding = entry && Object.hasOwn(entry, 'value') ? entry.value : null;
  if (!entry || binding === undefined) return;
  const [field, mode, fallback] = ['field', 'mode', 'fallback'].map((key) => ownValue(binding, key));
  return { field, mode, fallback };
}

/** The schema field named exactly `name`, its type read once; none when the schema cannot be read.
 * @param {DocSchema} schema @param {string} name @returns {{ type: unknown } | undefined}
 */
function schemaField(schema, name) {
  try {
    const fields = ownValue(schema, 'fields');
    for (const entry of Array.isArray(fields) ? fields : []) {
      if (ownValue(entry, 'name') === name) return { type: ownValue(entry, 'type') };
    }
  } catch { /* a schema that cannot be read has no fields */ }
}

/** The block's own type: the only one its modes are looked up by. @param {unknown} block */
function blockType(block) {
  const type = ownValue(block, 'type');
  return typeof type === 'string' ? type : '';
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

/** The finding, or the path and type of a binding that fits; neither when the block has no binding.
 * @param {BindingBlock} block @param {DocSchema} schema @param {string} path
 * @returns {{ finding?: Finding, parts?: string[], type?: FieldSchema['type'] }}
 */
function checkBinding(block, schema, path) {
  const binding = readBinding(block);
  if (!binding) return {};
  const parts = fieldPath(binding.field);
  if (!parts)
    return { finding: { code: 'binding-path', path: `${path}.field`, message: 'a binding needs a safe field path' } };
  const field = schemaField(schema, parts.join('.'));
  if (!field) {
    const message = 'the binding field is absent from the schema';
    return { finding: { code: 'binding-field', path: `${path}.field`, message } };
  }
  const type = isFieldType(field.type) ? field.type : undefined;
  const mode = type && FIELD_MODES.get(type);
  const allowed = BLOCK_MODES.get(blockType(block));
  if (!type || !mode || (allowed && !allowed.includes(mode)) || (binding.mode !== undefined && binding.mode !== mode))
    return { finding: { code: 'binding-type', path, message: 'the field type and binding mode must fit the block' } };
  if (binding.fallback !== undefined && typeof binding.fallback !== 'string') {
    const message = 'the binding fallback must be a string';
    return { finding: { code: 'binding-fallback', path: `${path}.fallback`, message } };
  }
  return { parts, type };
}

/** Checks the attachment independently of the data currently stored at the path.
 * @param {BindingBlock} block @param {DocSchema} schema @param {string} path @returns {Finding | undefined}
 */
export function bindingFinding(block, schema, path) {
  return checkBinding(block, schema, path).finding;
}

/** @param {BindingSection} section @param {DocValues} doc @param {DocSchema} schema @returns {Finding[]} */
export function validateBindings(section, doc, schema) {
  const findings = [];
  for (const [index, block] of section.blocks.entries()) {
    const path = `blocks[${index}].binding`;
    const { finding, parts, type } = checkBinding(block, schema, path);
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
  const binding = readBinding(block);
  const live = boundValue(binding, doc);
  if (live !== undefined) return live;
  const type = blockType(block);
  const own = (/** @type {string} */ key) => ownValue(block, key);
  const mode = binding?.mode ?? BLOCK_MODES.get(type)?.[0];
  if (type === 'heading') return own('heading') ?? own('text') ?? own('content');
  if (mode === 'media') return own('content') ?? own('src') ?? own('caption') ?? own('text');
  if (mode === 'link') return own('href') ?? own('content') ?? own('text');
  if (mode === 'text') return own('text') ?? own('content');
  return own('content') ?? own('text');
}

/** Project into the block's content and any corresponding canvas slot, keeping its identity and arrangement.
 * @param {BindingBlock} block @param {DocValues} doc @returns {BindingBlock}
 */
export function projectBlock(block, doc) {
  const binding = readBinding(block);
  const live = boundValue(binding, doc);
  if (live === undefined) return block;
  const content = structuredClone(live);
  /** @type {BindingBlock} */ const next = { ...block, content };
  const type = blockType(block);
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

/** @template {BindingSection} S @param {S} section @param {DocValues} doc @returns {S} */
export function projectSectionWithDoc(section, doc) {
  return { ...section, blocks: section.blocks.map((block) => projectBlock(block, doc)) };
}
