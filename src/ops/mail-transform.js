import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType, resolveBlockValue } from '../model/binding.js';
import { blockName } from '../model/block-name.js';
import { copyData, IntentError, isDataRecord, normalizeIntent } from '../model/intent.js';
import { webPlacementLoss } from './web-placement-loss.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').FieldSchema} FieldSchema */
/** @typedef {import('../model/intent.js').AuthorIntent} AuthorIntent */
/** @typedef {{ doc?: DocValues, schema?: DocSchema }} BindingContext */
/** @typedef {{ field: FieldSchema, readonly: true, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{ kind: string, src?: unknown, alt?: unknown, caption?: unknown }} Fallback */
/** @typedef {{
 *   id: string, type: string, sourceType: string, intent: AuthorIntent, content: DocValues,
 *   boundFields: BoundField[], fallback?: Fallback
 * }} MailNode */
/** @typedef {{ keepTogether: boolean, readingGroup?: string, nodes: MailNode[] }} Chunk */

const MAIL_TYPES = new Map([
  ['hero', 'card'], ['heading', 'card'], ['figure', 'card'], ['image', 'card'], ['cards', 'card'],
  ['body', 'callout'], ['paragraph', 'callout'], ['text', 'callout'], ['rich-text', 'callout'], ['quote', 'callout'],
  ['callout', 'callout'], ['list', 'callout'], ['field-bound', 'callout'], ['action', 'button'], ['link', 'button'],
  ['button', 'button'],
  ['form', 'form'],
]);

export class MailTransformError extends Error {
  /** @param {Finding} finding */
  constructor(finding) {
    super(`${finding.path}: ${finding.message}`);
    this.name = 'MailTransformError';
    this.finding = finding;
  }
}

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new MailTransformError({ code, path, message });
}

/** @param {unknown} value @param {string} path */
function snapshot(value, path) {
  return copyData(value, path, (at, message) => refuse('mail-data', at, message));
}

/** @param {BindingContext} context */
function bindingContext({ doc = {}, schema = { type: '', fields: [] } }) {
  doc = snapshot(doc, 'doc');
  schema = snapshot(schema, 'schema');
  if (!isDataRecord(doc) || !isDataRecord(schema) || !Array.isArray(schema.fields))
    refuse('mail-schema', 'schema', 'expected document values and a field schema');
  /** @type {Map<string, FieldSchema>} */ const fields = new Map();
  for (const field of schema.fields) {
    if (!fieldPath(field?.name) || !isFieldType(field.type) || typeof field.title !== 'string' ||
      (field.required !== undefined && typeof field.required !== 'boolean') || fields.has(field.name))
      refuse('mail-schema', 'schema.fields', 'expected unique safe field names, types, titles and required flags');
    fields.set(field.name, field);
  }
  return { doc, schema, fields };
}

/** @param {BindingBlock} block @param {DocSchema} schema @param {Set<string>} refs @param {string} path */
function collectIntent(block, schema, refs, path) {
  const binding = block.binding;
  if (Object.hasOwn(block, 'binding')) {
    if (!isDataRecord(binding)) refuse('binding-path', `${path}.binding`, 'expected a field binding record');
    const source = block.type === 'action' ? { ...block, type: 'button' } : block;
    const finding = bindingFinding(source, schema, `${path}.binding`);
    if (finding) throw new MailTransformError(finding);
    refs.add(binding.field);
  }
  let intent;
  try {
    const declared = isDataRecord(block.intent) && Object.hasOwn(block.intent, 'boundFieldRefs');
    intent = normalizeIntent(block.intent, binding && declared ? [binding.field] : []);
  } catch (error) {
    if (!(error instanceof IntentError)) throw error;
    const finding = error.findings[0];
    throw new MailTransformError({ ...finding, path: `${path}.${finding.path}` });
  }
  for (const field of intent.boundFieldRefs ?? []) refs.add(field);
  return intent;
}

/** @param {unknown} value @param {DocSchema} schema @param {Set<string>} refs @param {string} path */
function collectNestedRefs(value, schema, refs, path) {
  if (!Array.isArray(value) && !isDataRecord(value)) return;
  if (isDataRecord(value) && typeof value.type === 'string') {
    const hasIntent = Object.hasOwn(value, 'intent');
    if (hasIntent || Object.hasOwn(value, 'binding')) {
      const intent = collectIntent(/** @type {BindingBlock} */ (value), schema, refs, path);
      if (hasIntent) value.intent = intent;
    }
  }
  for (const [key, child] of Object.entries(value)) collectNestedRefs(child, schema, refs, `${path}.${key}`);
}

/** @param {BindingBlock} block @param {ReturnType<typeof bindingContext>} context @param {string} path
 * @returns {MailNode}
 */
function mailNode(block, { doc, schema, fields }, path) {
  const { id, type: sourceType, intent: _intent, ...content } = block;
  const type = MAIL_TYPES.get(sourceType);
  if (!type) refuse('mail-block-type', path, 'this block type has no mail representation');
  const refs = new Set();
  const intent = collectIntent(block, schema, refs, path);
  collectNestedRefs(content, schema, refs, path);
  if (sourceType === 'field-bound' && !refs.size) refuse('binding-field', path, 'a field-bound block needs a field');
  const boundFields = [...refs].sort().map((name) => {
    const field = fields.get(name);
    if (!field) refuse('binding-field', path, `field ${name} is absent from the schema`);
    const value = resolveBlockValue({ id, type: sourceType, binding: { field: name } }, doc);
    if (value != null && !acceptsFieldValue(field.type, value))
      refuse('binding-value', path, `field ${name} has the wrong stored type`);
    return { field: structuredClone(field), readonly: /** @type {const} */ (true),
      placeholder: value == null, ...(value != null && { value: structuredClone(value) }) };
  });
  const fallback = fallbackFor(sourceType, content, intent);
  return { id, type, sourceType, intent, content, boundFields, ...(fallback && { fallback }) };
}

/** @param {string} sourceType @param {DocValues} content @param {AuthorIntent} intent
 * @returns {Fallback | undefined}
 */
function fallbackFor(sourceType, content, { fallbackKind }) {
  if (sourceType !== 'figure' && sourceType !== 'image') return fallbackKind ? { kind: fallbackKind } : undefined;
  const media = isDataRecord(content.child) ? content.child : {};
  const fallback = { kind: fallbackKind ?? 'alt-text' };
  for (const key of ['src', 'alt', 'caption']) {
    const value = content[key] ?? media[key];
    if (value !== undefined) fallback[key] = structuredClone(value);
  }
  return fallback;
}

/** Named groups follow first occurrence. Within each, higher priorities lead and ties keep source order.
 * Untagged blocks retain source order. One keepTogether request keeps its entire group in a single chunk.
 * @param {MailNode[]} nodes @returns {Chunk[]}
 */
function stack(nodes) {
  /** @type {Map<string | MailNode, Chunk>} */ const groups = new Map();
  for (const node of nodes) {
    const { readingGroup } = node.intent;
    const key = readingGroup ?? node;
    if (!groups.has(key))
      groups.set(key, { keepTogether: false, ...(readingGroup !== undefined && { readingGroup }), nodes: [] });
    const group = groups.get(key);
    group.nodes.push(node);
    group.keepTogether ||= node.intent.keepTogether === true;
  }
  return [...groups.values()].flatMap((group) => {
    group.nodes.sort((a, b) => (b.intent.priority ?? 0) - (a.intent.priority ?? 0));
    if (group.keepTogether) return [group];
    return group.nodes.map((node) => ({ ...group, nodes: [node] }));
  });
}

/** Lower a Web section to mail IR and record the omission of Web placement.
 * @param {unknown} section @param {BindingContext} [context]
 */
export function transformWebToMail(section, context = {}) {
  const web = snapshot(section, 'section');
  if (web?.type !== 'section' || typeof web.id !== 'string' || !web.id.trim() ||
    !Array.isArray(web.blocks) || !web.blocks.length)
    refuse('mail-section', 'section', 'expected a section with an id and at least one block');
  const { id, type: _type, blocks, layout: _layout, ...sectionData } = web;
  const state = bindingContext(context);
  const ids = new Set();
  const nodes = blocks.map((/** @type {BindingBlock} */ block, index) => {
    const path = `section.blocks[${index}]`;
    if (!isDataRecord(block) || typeof block.id !== 'string' || !block.id.trim() || ids.has(block.id))
      refuse('mail-block-id', path, 'each block needs a unique id');
    ids.add(block.id);
    return mailNode(block, state, path);
  });
  const chunks = stack(nodes);
  const placementLoss = webPlacementLoss(web);
  const ledger = {
    losses: placementLoss ? [placementLoss] : [],
    entries: chunks.flatMap(({ nodes }) => nodes.map(({ id, sourceType, type, intent, boundFields, fallback }) => ({
      id, sourceType, type, intent: structuredClone(intent), boundFieldRefs: boundFields.map(({ field }) => field.name),
      ...(fallback && { fallback: structuredClone(fallback) }),
    }))),
  };
  return { id, type: 'table', frame: 'mail', columns: 1, responsive: true, sectionData, chunks, ledger };
}

/** @param {unknown} a @param {unknown} b @returns {boolean} */
function equalData(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, index) => equalData(item, b[index]));
  if (!isDataRecord(a) || !isDataRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && equalData(a[key], b[key]));
}

/** @param {Chunk[]} chunks */
function chunkOrder(chunks) {
  return chunks.map(({ readingGroup, keepTogether, nodes }) => [readingGroup, keepTogether, nodes.map(({ id }) => id)]);
}

/** Verify against the Web source.
 * @param {unknown} section @param {unknown} mail @param {BindingContext} [context]
 * @returns {{ ok: boolean, findings: Finding[] }}
 */
export function verifyMailIntegrity(section, mail, context = {}) {
  const expected = transformWebToMail(section, context);
  let actual;
  try {
    actual = snapshot(mail, 'mail');
  } catch (error) {
    if (!(error instanceof MailTransformError)) throw error;
    return { ok: false, findings: [error.finding] };
  }
  /** @type {Finding[]} */ const findings = [];
  const add = (code, path, message) => findings.push({ code, path, message });
  for (const key of ['id', 'type', 'frame', 'columns', 'responsive', 'sectionData', 'ledger']) {
    if (!equalData(actual?.[key], expected[key])) add('mail-contract', key, 'changed mail table data');
  }
  if (!Array.isArray(actual?.chunks) || actual.chunks.some((chunk) =>
    !isDataRecord(chunk) || !Array.isArray(chunk.nodes) || chunk.nodes.some((node) => !isDataRecord(node)))) {
    add('mail-chunks', 'chunks', 'expected chunks of mail nodes');
    return { ok: false, findings };
  }
  if (!equalData(chunkOrder(actual.chunks), chunkOrder(expected.chunks)))
    add('mail-order', 'chunks', 'changed block order or keepTogether boundaries');
  const wanted = new Map(expected.chunks.flatMap(({ nodes }) => nodes.map((node) => [node.id, node])));
  const name = ({ content, sourceType }) => blockName({ ...content, type: sourceType }, context.doc);
  for (const [index, node] of actual.chunks.flatMap(({ nodes }) => nodes).entries()) {
    const source = wanted.get(node.id);
    const path = `mail.nodes[${index}]`;
    if (!source) {
      add('mail-block-extra', path, 'unexpected or duplicate block');
      continue;
    }
    wanted.delete(node.id);
    for (const key of ['type', 'sourceType', 'content', 'intent', 'boundFields', 'fallback']) {
      if (!equalData(source[key], node[key])) add('mail-block-changed', `${path}.${key}`, `changed “${name(source)}”`);
    }
  }
  for (const node of wanted.values()) add('mail-block-missing', 'chunks', `missing “${name(node)}”`);
  return { ok: findings.length === 0, findings };
}
