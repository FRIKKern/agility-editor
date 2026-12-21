import { alias, checkBinding, checkFields, checkLinks, withType } from './portable-bridge-check.js';
import { append, assign, BRIDGE, bridgeReader, drop, has, invalid, isList, isRec, keysOf, list, own, put, record, trim }
  from './portable-bridge-read.js';

/** @typedef {Record<string, unknown>} Data */

const ROOTS = ['sections', 'section', 'binding-state'], BODY_ROOTS = ['blocks', 'sections', 'section'];
const MEDIA = ['src', 'alt', 'width', 'height'];
const PROJECTED = /** @type {Record<string, true>} */ ({ __proto__: null, type: true, text: true, content: true,
  blocks: true, child: true, caption: true, label: true, href: true, src: true, alt: true, width: true, height: true });

/** @param {unknown} value @returns {Data} */
const recordOr = (value) => isRec(value) ? value : record();
/** @param {...unknown} items */
function listOf(...items) {
  const out = list();
  for (let i = 0; i < items.length; i++) append(out, items[i]);
  return out;
}
/** `source`'s slots, in order, without `skip`. @param {Data} source @param {string[]} skip */
function without(source, skip) {
  const out = record(), keys = keysOf(source);
  for (let i = 0; i < keys.length; i++) {
    let kept = true;
    for (let j = 0; j < skip.length; j++) if (keys[i] === skip[j]) kept = false;
    if (kept) put(out, keys[i], source[keys[i]]);
  }
  return out;
}

/** Add reader-facing slots and remember just the overwritten slots for the return trip.
 * @param {Data} block @param {Data} changes
 */
function project(block, changes) {
  const restore = record(), keys = keysOf(changes);
  for (let i = 0; i < keys.length; i++) put(restore, keys[i], has(block, keys[i]) ? listOf(block[keys[i]]) : list());
  for (let i = 0; i < keys.length; i++) {
    const value = changes[keys[i]];
    if (value === undefined) drop(block, keys[i]);
    else put(block, keys[i], value);
  }
  if (keys.length) put(block, BRIDGE, restore);
  return block;
}

/** @param {Data} block @param {string} path */
function unproject(block, path) {
  if (!has(block, BRIDGE)) return block;
  const restore = block[BRIDGE];
  if (!isRec(restore)) invalid(path, 'invalid bridge metadata');
  const keys = keysOf(restore);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], before = restore[key];
    if (!has(PROJECTED, key) || !isList(before) || before.length > 1) invalid(`${path}.${key}`, 'invalid bridge slot');
    if (before.length === 1) put(block, key, before[0]);
    else drop(block, key);
  }
  drop(block, BRIDGE);
  return block;
}

/** @param {Data} block @param {string} type */
function mediaSlots(block, type) {
  const child = recordOr(block.child);
  const content = typeof block.content === 'string' ? record() : recordOr(block.content);
  if (typeof block.content === 'string') put(content, 'src', block.content);
  const media = record();
  for (let i = 0; i < MEDIA.length; i++) {
    const key = MEDIA[i], value = block[key] ?? content[key];
    if (!(value === undefined || has(type === 'figure' ? child : block, key))) put(media, key, value);
  }
  const caption = block.caption === undefined ? content.caption ?? child.caption : undefined;
  const slots = record();
  if (type === 'image') assign(slots, media);
  else if (keysOf(media).length > 0) {
    const image = record();
    put(image, 'type', 'image');
    put(slots, 'child', assign(assign(image, child), media));
  }
  if (caption !== undefined) put(slots, 'caption', caption);
  return slots;
}

/** @param {Data} block @param {string} type @returns {Data} */
function readerSlots(block, type) {
  const next = alias(type) ?? type, changes = record();
  if (next !== block.type) put(changes, 'type', next);
  if (next === 'figure' || next === 'image') return assign(changes, mediaSlots(block, next));
  if (next === 'action') {
    const href = block.url ?? (typeof block.content === 'string' ? block.content : undefined);
    if (block.href === undefined && href !== undefined) put(changes, 'href', href);
    if (block.label === undefined && typeof block.text === 'string') put(changes, 'label', block.text);
  }
  if (next === 'heading' && typeof block.heading === 'string' && block.heading !== block.text)
    put(changes, 'text', block.heading);
  if (next === 'heading' || next === 'paragraph') {
    if (typeof block.content === 'string') {
      put(changes, 'content', undefined);
      if (block.text === undefined && changes.text === undefined) put(changes, 'text', block.content);
    } else if (isList(own(block.content, 'blocks')) && block.blocks === undefined) {
      put(changes, 'type', 'section');
      put(changes, 'blocks', own(block.content, 'blocks'));
      put(changes, 'content', undefined);
    }
  }
  return changes;
}

/** @typedef {{ portable: boolean, schema: Data }} Context */

/** @param {unknown} items @param {string} path @param {Context} context @param {string} [expected] */
function walkList(items, path, context, expected) {
  if (!isList(items)) invalid(path, 'expected an ordered block list');
  const out = list();
  for (let index = 0; index < items.length; index++)
    append(out, walkBlock(items[index], `${path}[${index}]`, context, expected));
  return out;
}

/** @param {unknown} input @param {string} path @param {Context} context @param {string} [expected] @returns {Data} */
function walkBlock(input, path, context, expected) {
  if (!isRec(input)) invalid(path, 'expected a block record');
  const at = `${path}.${BRIDGE}`;
  if (context.portable && has(input, BRIDGE)) invalid(at, 'reserved for bridge metadata');
  const block = context.portable ? input : unproject(input, at);
  const type = block.type ?? expected;
  if (typeof type !== 'string' || !trim(type) || (expected === 'section' && type !== expected))
    invalid(`${path}.type`, 'invalid block type');
  if (has(block, 'id') && (typeof block.id !== 'string' || !trim(block.id))) invalid(`${path}.id`, 'invalid block id');
  checkBinding(withType(block, type), context.schema, `${path}.binding`);
  if (type === 'section' || has(block, 'blocks'))
    put(block, 'blocks', walkList(block.blocks, `${path}.blocks`, context));
  if (isRec(block.child)) put(block, 'child', walkBlock(block.child, `${path}.child`, context, 'image'));
  if (isList(own(block.content, 'blocks')))
    put(/** @type {Data} */ (block.content), 'blocks',
      walkList(own(block.content, 'blocks'), `${path}.content.blocks`, context));
  return context.portable ? project(block, readerSlots(block, type)) : block;
}

/** One reader for the call, and its copy of `input`, which must be a record. @param {unknown} input
 * @param {string} path */
function snapshot(input, path) {
  const reader = bridgeReader(), data = reader.read(input, path);
  if (!isRec(data)) invalid(path, 'expected a document record');
  return { reader, data };
}

/** Export an Agility block document, section, section list, or binding state as PortableDoc data.
 * `doc` carries nested values, `schema` carries the ordered declarations, and `surfaces` carries Tier-1 metadata.
 * @param {unknown} source @returns {Data}
 */
export function toPortableDoc(source) {
  const { reader, data: input } = snapshot(source, 'agility');
  if (has(input, BRIDGE)) invalid(BRIDGE, 'reserved PortableDoc key');
  if (has(input, 'fields')) invalid('fields', 'reserved PortableDoc key');
  const doc = input.doc, schema = input.schema, surfaces = input.surfaces;
  const body = without(input, ['doc', 'schema', 'surfaces']), shared = record();
  if (doc !== undefined) put(shared, 'fields', doc);
  if (schema !== undefined) put(shared, 'schema', schema);
  if (surfaces !== undefined) put(shared, 'surfaces', surfaces);
  const context = { __proto__: null, portable: true, schema: checkFields(schema, doc, 'doc') };
  let shape, blocks, rest = record();
  if (body.type === 'section') {
    if (has(body, 'sections') || has(body, 'section')) invalid('agility', 'ambiguous block root');
    shape = 'section';
    blocks = listOf(body);
  } else {
    const found = list();
    for (let i = 0; i < BODY_ROOTS.length; i++) if (has(body, BODY_ROOTS[i])) append(found, BODY_ROOTS[i]);
    if (found.length !== 1) invalid('agility', 'expected one block or section root');
    const root = /** @type {string} */ (found[0]), children = body[root];
    rest = without(body, [root]);
    shape = root === 'section' ? 'binding-state' : root === 'sections' ? root : undefined;
    blocks = root === 'section' ? listOf(children) : children;
  }
  checkLinks(blocks, 'blocks');
  blocks = walkList(blocks, 'blocks', context, shape ? 'section' : undefined);
  checkLinks(blocks, 'blocks');
  const out = assign(record(), rest);
  put(out, 'blocks', blocks);
  assign(out, shared);
  if (shape) put(out, BRIDGE, shape);
  return reader.plain(out);
}

/** Import a PortableDoc payload, restoring Agility authoring slots when bridge metadata is present.
 * @param {unknown} payload @returns {Data}
 */
export function fromPortableDoc(payload) {
  const { reader, data: input } = snapshot(payload, 'portable');
  const blocks = input.blocks, fields = input.fields, schema = input.schema, shape = input[BRIDGE];
  const rest = without(input, ['blocks', 'fields', 'schema', BRIDGE]);
  if (has(rest, 'doc')) invalid('doc', 'reserved Agility key');
  if (has(rest, 'sections')) invalid('sections', 'reserved Agility key');
  if (has(rest, 'section')) invalid('section', 'reserved Agility key');
  if (shape !== undefined && shape !== ROOTS[0] && shape !== ROOTS[1] && shape !== ROOTS[2])
    invalid(BRIDGE, 'invalid document shape');
  const context = { __proto__: null, portable: false, schema: checkFields(schema, fields, 'fields') };
  checkLinks(blocks, 'blocks');
  const children = walkList(blocks, 'blocks', context, shape ? 'section' : undefined);
  checkLinks(children, 'blocks');
  const shared = record();
  if (fields !== undefined) put(shared, 'doc', fields);
  if (schema !== undefined) put(shared, 'schema', schema);
  const out = assign(record(), rest);
  if (shape === 'sections') put(out, 'sections', children);
  else if (!shape) put(out, 'blocks', children);
  else if (children.length !== 1) invalid('blocks', 'expected a single root section');
  else if (shape === 'binding-state') put(out, 'section', children[0]);
  else assign(out, children[0]);
  return reader.plain(assign(out, shared));
}
