import { acceptsFieldValue, bindingFinding, fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { validateFieldSchema } from './field-schema.js';

/** @typedef {Record<string, any>} Data */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */

const BRIDGE = 'agilityBridge';
const ROOTS = ['sections', 'section', 'binding-state'];
const ALIASES = new Map([['text', 'paragraph'], ['rich-text', 'paragraph'], ['button', 'action'], ['link', 'action']]);
const MEDIA = ['src', 'alt', 'width', 'height'];
const PROJECTED = new Set(['type', 'text', 'content', 'blocks', 'child', 'caption', 'label', 'href', ...MEDIA]);
const EMPTY_SCHEMA = { type: 'page', fields: [] };

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw Object.assign(new TypeError(`${path}: ${message}`), { path });
}

const record = (value) => isDataRecord(value) ? value : {};
const read = (values, name) => fieldPath(name).reduce((owner, key) =>
  isDataRecord(owner) && Object.hasOwn(owner, key) ? owner[key] : undefined, values);

function checkUrl(value, path) {
  if (!acceptsFieldValue('url', value) || /^(?:\/\/|(?:mailto|tel):$)|[\x00-\x1f\x7f-\x9f]/i.test(value))
    invalid(path, 'expected a safe link target');
}

/** Inspect links in nested blocks, inline nodes, and inline mark attributes. */
function checkLinks(value, path) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => checkLinks(entry, `${path}[${index}]`));
  } else if (isDataRecord(value)) {
    const action = value.type === 'action' || (typeof value.type === 'string' && ALIASES.get(value.type) === 'action');
    if (action && value.href === undefined && value.url === undefined && typeof value.content === 'string')
      checkUrl(value.content, `${path}.content`);
    for (const [key, entry] of Object.entries(value)) {
      const at = `${path}.${key}`;
      if (key === 'href' || (key === 'url' && action)) checkUrl(entry, at);
      else if (key !== BRIDGE) checkLinks(entry, at);
    }
  }
}

/** @returns {DocSchema} */
function checkFields(schema, values, path) {
  if (values !== undefined && !isDataRecord(values)) invalid(path, 'expected a field values record');
  if (schema === undefined) return EMPTY_SCHEMA;
  const [issue] = validateFieldSchema(schema);
  if (issue) invalid(issue.path ? `schema.${issue.path}` : 'schema', issue.message);
  for (const field of schema.fields) {
    const value = read(values, field.name);
    const at = `${path}.${field.name}`;
    if (value != null && !acceptsFieldValue(field.type, value)) invalid(at, 'value does not fit its field type');
    if (field.type === 'url' && value != null) checkUrl(value, at);
    if (field.type === 'url' && Object.hasOwn(field, 'default'))
      checkUrl(field.default, `schema.${field.name}.default`);
    if (field.type === 'portableDoc') {
      checkLinks(value?.blocks, at);
      checkLinks(field.default?.blocks, `schema.${field.name}.default`);
    }
  }
  return schema;
}

function checkBinding(block, schema, path) {
  const { binding } = block;
  if (!Object.hasOwn(block, 'binding')) return;
  if (!isDataRecord(binding) || !fieldPath(binding.field)) invalid(path, 'expected a safe field binding');
  const source = block.type === 'action' ? { ...block, type: 'button' } : block;
  const issue = bindingFinding(/** @type {BindingBlock} */ (source), schema, path);
  if (issue) invalid(issue.path, issue.message);
  const field = schema.fields.find(({ name }) => name === binding.field);
  if (field.type === 'url' && binding.fallback !== undefined) checkUrl(binding.fallback, `${path}.fallback`);
}

/** Add reader-facing slots and remember just the overwritten slots for the return trip.
 * @param {Data} block @param {Data} changes
 */
function project(block, changes) {
  const restore = Object.fromEntries(Object.keys(changes).map((key) => [key,
    Object.hasOwn(block, key) ? [block[key]] : [],
  ]));
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) delete block[key];
    else block[key] = value;
  }
  if (Object.keys(restore).length) block[BRIDGE] = restore;
  return block;
}

function unproject(block, path) {
  if (!Object.hasOwn(block, BRIDGE)) return block;
  const restore = block[BRIDGE];
  if (!isDataRecord(restore)) invalid(path, 'invalid bridge metadata');
  for (const [key, before] of Object.entries(restore)) {
    if (!PROJECTED.has(key) || !Array.isArray(before) || before.length > 1)
      invalid(`${path}.${key}`, 'invalid bridge slot');
    if (before.length === 1) block[key] = before[0];
    else delete block[key];
  }
  delete block[BRIDGE];
  return block;
}

function mediaSlots(block, type) {
  const child = record(block.child);
  /** @type {Data} */
  const content = typeof block.content === 'string' ? { src: block.content } : record(block.content);
  const media = Object.fromEntries(MEDIA.flatMap((key) => {
    const value = block[key] ?? content[key];
    return value === undefined || Object.hasOwn(type === 'figure' ? child : block, key) ? [] : [[key, value]];
  }));
  const caption = block.caption === undefined ? content.caption ?? child.caption : undefined;
  if (type === 'image') return { ...media, ...(caption !== undefined && { caption }) };
  const needsChild = Object.keys(media).length > 0;
  return {
    ...(needsChild && { child: { type: 'image', ...child, ...media } }),
    ...(caption !== undefined && { caption }),
  };
}

/** @param {Data} block @param {string} type @returns {Data} */
function readerSlots(block, type) {
  const next = ALIASES.get(type) ?? type;
  const changes = next === block.type ? {} : { type: next };
  if (next === 'figure' || next === 'image') return { ...changes, ...mediaSlots(block, next) };
  if (next === 'action') {
    const href = block.url ?? (typeof block.content === 'string' ? block.content : undefined);
    if (block.href === undefined && href !== undefined) changes.href = href;
    if (block.label === undefined && typeof block.text === 'string') changes.label = block.text;
  }
  if (next === 'heading' && typeof block.heading === 'string' && block.heading !== block.text)
    changes.text = block.heading;
  if (next === 'heading' || next === 'paragraph') {
    if (typeof block.content === 'string') {
      changes.content = undefined;
      if (block.text === undefined && changes.text === undefined) changes.text = block.content;
    } else if (Array.isArray(block.content?.blocks) && block.blocks === undefined) {
      Object.assign(changes, { type: 'section', blocks: block.content.blocks, content: undefined });
    }
  }
  return changes;
}

/** @typedef {{ portable: boolean, schema: DocSchema }} Context */

/** @param {unknown} list @param {string} path @param {Context} context @param {string} [expected] */
function walkList(list, path, context, expected) {
  if (!Array.isArray(list)) invalid(path, 'expected an ordered block list');
  return list.map((block, index) => walkBlock(block, `${path}[${index}]`, context, expected));
}

/** @param {unknown} input @param {string} path @param {Context} context @param {string} [expected] */
function walkBlock(input, path, context, expected) {
  if (!isDataRecord(input)) invalid(path, 'expected a block record');
  const at = `${path}.${BRIDGE}`;
  if (context.portable && Object.hasOwn(input, BRIDGE)) invalid(at, 'reserved for bridge metadata');
  const block = /** @type {Data} */ (context.portable ? input : unproject(input, at));
  const type = block.type ?? expected;
  if (typeof type !== 'string' || !type.trim() || (expected === 'section' && type !== expected))
    invalid(`${path}.type`, 'invalid block type');
  if (Object.hasOwn(block, 'id') && (typeof block.id !== 'string' || !block.id.trim()))
    invalid(`${path}.id`, 'invalid block id');
  checkBinding({ ...block, type }, context.schema, `${path}.binding`);
  if (type === 'section' || Object.hasOwn(block, 'blocks'))
    block.blocks = walkList(block.blocks, `${path}.blocks`, context);
  if (isDataRecord(block.child)) block.child = walkBlock(block.child, `${path}.child`, context, 'image');
  if (Array.isArray(block.content?.blocks))
    block.content.blocks = walkList(block.content.blocks, `${path}.content.blocks`, context);
  return context.portable ? project(block, readerSlots(block, type)) : block;
}

/** @param {unknown} input @param {string} path @returns {Data} */
function snapshot(input, path) {
  const data = copyData(input, path, invalid);
  if (!isDataRecord(data)) invalid(path, 'expected a document record');
  return data;
}

/** Export an Agility block document, section, section list, or binding state as PortableDoc data.
 * `doc` carries nested values, `schema` carries the ordered declarations, and `surfaces` carries Tier-1 metadata.
 * @param {unknown} source @returns {Data}
 */
export function toPortableDoc(source) {
  const input = snapshot(source, 'agility');
  for (const key of [BRIDGE, 'fields']) {
    if (Object.hasOwn(input, key)) invalid(key, 'reserved PortableDoc key');
  }
  const { doc, schema, surfaces, ...body } = input;
  const shared = { ...(doc !== undefined && { fields: doc }), ...(schema !== undefined && { schema }),
    ...(surfaces !== undefined && { surfaces }) };
  const context = { portable: true, schema: checkFields(schema, doc, 'doc') };
  let shape;
  let blocks;
  let rest = {};
  if (body.type === 'section') {
    if (Object.hasOwn(body, 'sections') || Object.hasOwn(body, 'section')) invalid('agility', 'ambiguous block root');
    shape = 'section';
    blocks = [body];
  } else {
    const roots = ['blocks', 'sections', 'section'].filter((key) => Object.hasOwn(body, key));
    if (roots.length !== 1) invalid('agility', 'expected one block or section root');
    const [root] = roots;
    const { [root]: children, ...metadata } = body;
    rest = metadata;
    shape = root === 'section' ? 'binding-state' : root === 'sections' ? root : undefined;
    blocks = root === 'section' ? [children] : children;
  }
  checkLinks(blocks, 'blocks');
  blocks = walkList(blocks, 'blocks', context, shape ? 'section' : undefined);
  checkLinks(blocks, 'blocks');
  return { ...rest, blocks, ...shared, ...(shape && { [BRIDGE]: shape }) };
}

/** Import a PortableDoc payload, restoring Agility authoring slots when bridge metadata is present.
 * @param {unknown} payload @returns {Data}
 */
export function fromPortableDoc(payload) {
  const input = snapshot(payload, 'portable');
  const { blocks, fields, schema, [BRIDGE]: shape, ...rest } = input;
  for (const key of ['doc', 'sections', 'section']) {
    if (Object.hasOwn(rest, key)) invalid(key, 'reserved Agility key');
  }
  if (shape !== undefined && !ROOTS.includes(shape)) invalid(BRIDGE, 'invalid document shape');
  const context = { portable: false, schema: checkFields(schema, fields, 'fields') };
  checkLinks(blocks, 'blocks');
  const children = walkList(blocks, 'blocks', context, shape ? 'section' : undefined);
  checkLinks(children, 'blocks');
  const shared = { ...(fields !== undefined && { doc: fields }), ...(schema !== undefined && { schema }) };
  if (shape === 'sections') return { ...rest, sections: children, ...shared };
  if (!shape) return { ...rest, blocks: children, ...shared };
  if (children.length !== 1) invalid('blocks', 'expected a single root section');
  if (shape === 'binding-state') return { ...rest, section: children[0], ...shared };
  return { ...rest, ...children[0], ...shared };
}
