import { acceptsFieldValue, bindingFinding, resolveBlockValue } from '../model/binding.js';
import { blockName } from '../model/block-name.js';
import { IntentError, isDataRecord, normalizeIntent } from '../model/intent.js';
import { mailLayout } from './mail-columns.js';
import { bindingContext, field, MailTransformError, refuse, snapshot } from './mail-context.js';

export { MailTransformError };

/** @import { BindingBlock, DocSchema, DocValues, FieldSchema } from '../model/binding.js' */
/** @import { AuthorIntent } from '../model/intent.js' */
/** @import { Finding } from '../model/types.js' */
/** @typedef {import('./mail-context.js').BindingContext} BindingContext */
/** @typedef {{ field: FieldSchema, readonly: true, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{ kind: string, src?: unknown, alt?: unknown, caption?: unknown }} Fallback */
/** @typedef {{ id: string, type: string, sourceType: string, intent: AuthorIntent, content: DocValues,
 *   boundFields: BoundField[], fallback?: Fallback }} MailNode */
/** @typedef {{ keepTogether: boolean, readingGroup?: string, nodes: MailNode[] }} Chunk */

const MAIL_TYPES = new Map([
  ['hero', 'card'], ['heading', 'card'], ['figure', 'card'], ['image', 'card'], ['cards', 'card'],
  ['body', 'callout'], ['paragraph', 'callout'], ['text', 'callout'], ['rich-text', 'callout'], ['quote', 'callout'],
  ['callout', 'callout'], ['list', 'callout'], ['field-bound', 'callout'], ['action', 'button'], ['link', 'button'],
  ['button', 'button'], ['form', 'form'],
]);

/** @param {BindingBlock} block @param {DocSchema} schema @param {Set<string>} refs */
function collectIntent(block, schema, refs, path) {
  const binding = /** @type {BindingBlock['binding']} */ (field(block, 'binding')), own = field(block, 'intent');
  if (Object.hasOwn(block, 'binding')) {
    if (!isDataRecord(binding)) refuse('binding-path', `${path}.binding`, 'expected a field binding record');
    const source = block.type === 'action' ? { ...block, type: 'button' } : block;
    const finding = bindingFinding(source, schema, `${path}.binding`);
    if (finding) throw new MailTransformError(finding);
    refs.add(binding.field);
  }
  let intent;
  try {
    const declared = isDataRecord(own) && Object.hasOwn(own, 'boundFieldRefs');
    intent = normalizeIntent(own, binding && declared ? [binding.field] : []);
  } catch (error) {
    if (!(error instanceof IntentError)) throw error;
    const finding = error.findings[0];
    throw new MailTransformError({ ...finding, path: `${path}.${finding.path}` });
  }
  for (const ref of field(intent, 'boundFieldRefs') ?? []) refs.add(ref);
  return intent;
}

/** @param {unknown} value @param {DocSchema} schema @param {Set<string>} refs */
function collectNestedRefs(value, schema, refs, path) {
  if (!Array.isArray(value) && !isDataRecord(value)) return;
  if (isDataRecord(value) && typeof field(value, 'type') === 'string') {
    const hasIntent = Object.hasOwn(value, 'intent');
    if (hasIntent || Object.hasOwn(value, 'binding')) {
      const intent = collectIntent(/** @type {BindingBlock} */ (value), schema, refs, path);
      if (hasIntent) value.intent = intent;
    }
  }
  for (const [key, child] of Object.entries(value)) collectNestedRefs(child, schema, refs, `${path}.${key}`);
}

/** @param {BindingBlock} block @param {ReturnType<typeof bindingContext>} context @returns {MailNode | string} */
function mailNode(block, { doc, schema, fields }, path) {
  // Own data only: destructuring would read an `intent`, `id` or `type` that only Object.prototype holds.
  const id = field(block, 'id'), sourceType = field(block, 'type'), content = /** @type {DocValues} */ ({});
  for (const key of Object.keys(block)) if (key !== 'id' && key !== 'type' && key !== 'intent')
    content[key] = field(block, key);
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
  const type = MAIL_TYPES.get(sourceType);
  if (!type) return 'not sent in email';
  const level = field(content, 'level') ?? 2;
  const copy = field(content, 'heading') ?? field(content, 'text') ?? field(content, 'content')
    ?? field(content, 'label');
  if (sourceType === 'heading' && !refs.size && !String(copy ?? '').trim() &&
    typeof level === 'number' && Number.isInteger(level) && level >= 1 && level <= 6) return 'no text yet';
  const fallback = fallbackFor(sourceType, content, intent);
  return { id, type, sourceType, intent, content, boundFields, ...(fallback && { fallback }) };
}

/** @param {string} sourceType @param {DocValues} content @param {AuthorIntent} intent
 * @returns {Fallback | undefined} */
function fallbackFor(sourceType, content, intent) {
  const fallbackKind = field(intent, 'fallbackKind');
  if (sourceType !== 'figure' && sourceType !== 'image') return fallbackKind ? { kind: fallbackKind } : undefined;
  const child = field(content, 'child');
  const media = isDataRecord(child) ? child : {};
  const fallback = { kind: fallbackKind ?? 'alt-text' };
  for (const key of ['src', 'alt', 'caption']) {
    const value = field(content, key) ?? field(media, key);
    if (value !== undefined) fallback[key] = structuredClone(value);
  }
  return fallback;
}

/** @param {MailNode[]} nodes @returns {Chunk[]} */
function stack(nodes) {
  /** @type {Map<string | MailNode, Chunk>} */ const groups = new Map();
  for (const node of nodes) {
    const readingGroup = field(node.intent, 'readingGroup');
    const key = readingGroup ?? node;
    if (!groups.has(key))
      groups.set(key, { keepTogether: false, ...(readingGroup !== undefined && { readingGroup }), nodes: [] });
    const group = groups.get(key);
    group.nodes.push(node);
    group.keepTogether ||= field(node.intent, 'keepTogether') === true;
  }
  return [...groups.values()].flatMap((group) => {
    group.nodes.sort((a, b) => (field(b.intent, 'priority') ?? 0) - (field(a.intent, 'priority') ?? 0));
    if (group.keepTogether) return [group];
    return group.nodes.map((node) => ({ ...group, nodes: [node] }));
  });
}

/** The section as one mail table, refused with a MailTransformError. `context` is read once: null or none is no
 * document, and its `doc` and `schema` must be own data properties.
 * @param {unknown} section @param {BindingContext | null} [context] */
export function transformWebToMail(section, context) {
  return mailOf(section, context).mail;
}

/** The mail table and the bound context it was made from. @param {unknown} section @param {unknown} context */
function mailOf(section, context) {
  const web = snapshot(section, 'section');
  if (web?.type !== 'section' || typeof web.id !== 'string' || !web.id.trim() ||
    !Array.isArray(web.blocks) || !web.blocks.length)
    refuse('mail-section', 'section', 'expected a section with an id and at least one block');
  const { id, type: _type, blocks, layout, ...sectionData } = web;
  const state = bindingContext(context);
  const ids = new Set();
  /** @type {{ path: string, blockId: string, reason: string }[]} */ const omissions = [];
  const nodes = blocks.flatMap((/** @type {BindingBlock} */ block, i) => {
    const path = `section.blocks[${i}]`;
    if (!isDataRecord(block) || typeof block.id !== 'string' || !block.id.trim() || ids.has(block.id))
      refuse('mail-block-id', path, 'each block needs a unique id');
    ids.add(block.id);
    if (typeof block.type !== 'string' || !block.type.trim()) refuse('mail-block-shape', path, 'missing block type');
    const node = mailNode(block, state, path);
    if (typeof node !== 'string') return [node];
    omissions.push({ path: 'blocks', blockId: block.id, reason: node });
    return [];
  });
  const chunks = stack(nodes);
  const { bands, columns, losses } = mailLayout({ layout, blocks: nodes }, chunks);
  const ledger = {
    losses: [...omissions, ...losses],
    entries: chunks.flatMap(({ nodes }) => nodes.map(({ id, sourceType, type, intent, boundFields, fallback }) => ({
      id, sourceType, type, intent: structuredClone(intent), boundFieldRefs: boundFields.map(({ field }) => field.name),
      ...(fallback && { fallback: structuredClone(fallback) }),
    }))),
  };
  const mail = { id, type: 'table', frame: 'mail', columns, bands, responsive: true, sectionData, chunks, ledger };
  return { mail, state };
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

/** Whether `mail` is the table `section` makes. `context` is read once, as transformWebToMail reads it, and block
 * names come from the copy it made. @param {unknown} section @param {unknown} mail
 * @param {BindingContext | null} [context] */
export function verifyMailIntegrity(section, mail, context) {
  const { mail: expected, state } = mailOf(section, context);
  let actual;
  try {
    actual = snapshot(mail, 'mail');
  } catch (error) {
    if (!(error instanceof MailTransformError)) throw error;
    return { ok: false, findings: [error.finding] };
  }
  /** @type {Finding[]} */ const findings = [];
  const add = (code, path, message) => findings.push({ code, path, message });
  for (const key of ['id', 'type', 'frame', 'columns', 'bands', 'responsive', 'sectionData', 'ledger']) {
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
  const name = ({ content, sourceType: type }) => blockName({ ...content, type }, state.doc, state.schema.fields);
  for (const [index, node] of actual.chunks.flatMap(({ nodes }) => nodes).entries()) {
    const source = wanted.get(node.id);
    const path = `mail.nodes[${index}]`;
    if (!source) {
      add('mail-block-extra', path, 'unexpected or duplicate block');
      continue;
    }
    wanted.delete(node.id);
    for (const key of ['type', 'sourceType', 'content', 'intent', 'boundFields', 'fallback']) {
      if (!equalData(source[key], node[key]))
        add('mail-block-changed', `${path}.${key}`, `changed “${name(source)}”`);
    }
  }
  for (const node of wanted.values()) add('mail-block-missing', 'chunks', `missing “${name(node)}”`);
  return { ok: findings.length === 0, findings };
}
