// The mail nodes and chunks mail-transform.js makes from its own copy of a section. Every member is read as the
// copy's own (mail-context's `field`), so nothing planted on a prototype is read as data; lists are walked by index,
// never by an iterator; results are defined, never pushed or assigned; and every built-in is taken at load. Each sort
// comparison spends a step of the call's reader.
import { codePieces } from '../model/rich-text.js';
import { acceptsFieldValue, bindingFinding, resolveBlockValue } from '../model/binding.js';
import { IntentError, isDataRecord, normalizeIntent } from '../model/intent.js';
import { field, MailTransformError, refuse } from './mail-context.js';
import { append, cloneSpent, put, sortKeys, spend } from './mail-transform-budget.js';

/** @import { BindingBlock, DocSchema, DocValues, FieldSchema } from '../model/binding.js' */
/** @import { AuthorIntent } from '../model/intent.js' */
/** @typedef {import('./mail-transform-budget.js').Reader} Reader */
/** @typedef {ReturnType<typeof import('./mail-context.js').bindingContext>} Context */
/** @typedef {{ field: FieldSchema, readonly: true, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{ kind: string, src?: unknown, alt?: unknown, caption?: unknown }} Fallback */
/** @typedef {{ id: string, type: string, sourceType: string, intent: AuthorIntent, content: DocValues,
 *   boundFields: BoundField[], fallback?: Fallback }} MailNode */
/** @typedef {{ keepTogether: boolean, readingGroup?: string, nodes: MailNode[] }} Chunk */
/** @typedef {{ __proto__: null, set: Set<string>, list: string[] }} Refs */

const apply = Reflect.apply, construct = Reflect.construct, hasOwn = Object.hasOwn, keysOf = Object.keys;
const isArray = Array.isArray, isInteger = Number.isInteger, sort = Array.prototype.sort;
const trim = String.prototype.trim, SavedMap = Map, SavedSet = Set;
const mapGet = SavedMap.prototype.get, mapHas = SavedMap.prototype.has, mapSet = SavedMap.prototype.set;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;

const MAIL_TYPES = construct(SavedMap, []);
const PAIRS = [
  ['hero', 'card'], ['heading', 'card'], ['figure', 'card'], ['image', 'card'], ['cards', 'card'],
  ['body', 'callout'], ['paragraph', 'callout'], ['text', 'callout'], ['rich-text', 'callout'], ['quote', 'callout'],
  ['callout', 'callout'], ['list', 'callout'], ['field-bound', 'callout'], ['action', 'button'], ['link', 'button'],
  ['button', 'button'], ['form', 'form'],
];
for (let i = 0; i < PAIRS.length; i++) apply(mapSet, MAIL_TYPES, [PAIRS[i][0], PAIRS[i][1]]);
const MEDIA_KEYS = ['src', 'alt', 'caption'];

/** @param {unknown} record @param {string} key */
const owns = (record, key) => isDataRecord(record) && apply(hasOwn, undefined, [record, key]);

/** @param {Refs} refs @param {unknown} ref */
function addRef(refs, ref) {
  if (apply(setHas, refs.set, [ref])) return;
  apply(setAdd, refs.set, [ref]);
  append(refs.list, ref);
}

/** What String(value) writes, as far as blankness goes, with no toString or join looked up. @param {unknown} value
 * @returns {string} */
function text(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return `${/** @type {string} */ (value)}`;
  if (!apply(isArray, undefined, [value])) return '[object Object]';
  const list = /** @type {unknown[]} */ (value);
  let out = '';
  for (let i = 0; i < list.length; i++) out += (i ? ',' : '') + text(list[i]);
  return out;
}

/** @param {BindingBlock} block @param {DocSchema} schema @param {Refs} refs @param {string} path */
function collectIntent(block, schema, refs, path) {
  const binding = /** @type {BindingBlock['binding']} */ (field(block, 'binding')), own = field(block, 'intent');
  if (owns(block, 'binding')) {
    if (!isDataRecord(binding)) refuse('binding-path', `${path}.binding`, 'expected a field binding record');
    const source = field(block, 'type') === 'action' ? { ...block, type: 'button' } : block;
    const finding = bindingFinding(source, schema, `${path}.binding`);
    if (finding) throw new MailTransformError(finding);
    addRef(refs, field(binding, 'field'));
  }
  let intent;
  try {
    const declared = owns(own, 'boundFieldRefs');
    intent = normalizeIntent(own, binding && declared ? [field(binding, 'field')] : []);
  } catch (error) {
    if (!(error instanceof IntentError)) throw error;
    const found = field(error, 'findings'), finding = isArray(found) ? found[0] : undefined;
    throw new MailTransformError({ ...finding, path: `${path}.${field(finding, 'path')}` });
  }
  const declared = field(intent, 'boundFieldRefs');
  for (let i = 0; isArray(declared) && i < declared.length; i++) addRef(refs, declared[i]);
  return intent;
}

/** @param {unknown} value @param {DocSchema} schema @param {Refs} refs @param {string} path */
function collectNestedRefs(value, schema, refs, path) {
  if (!apply(isArray, undefined, [value]) && !isDataRecord(value)) return;
  if (isDataRecord(value) && typeof field(value, 'type') === 'string') {
    const hasIntent = owns(value, 'intent');
    if (hasIntent || owns(value, 'binding')) {
      const intent = collectIntent(/** @type {BindingBlock} */ (value), schema, refs, path);
      if (hasIntent) put(value, 'intent', intent);
    }
  }
  const keys = apply(keysOf, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    collectNestedRefs(field(value, keys[i]), schema, refs, `${path}.${keys[i]}`);
  }
}

/** @param {Reader} reader @param {BindingBlock} block @param {Context} context @param {string} path
 * @returns {MailNode | string} */
export function mailNode(reader, block, { doc, schema, fields }, path) {
  const id = field(block, 'id'), sourceType = field(block, 'type'), content = /** @type {DocValues} */ ({});
  const keys = apply(keysOf, undefined, [block]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== 'id' && key !== 'type' && key !== 'intent') put(content, key, field(block, key));
  }
  /** @type {Refs} */ const refs = { __proto__: null, set: /** @type {Set<string>} */ (construct(SavedSet, [])),
    list: [] };
  const intent = collectIntent(block, schema, refs, path);
  collectNestedRefs(content, schema, refs, path);
  if (sourceType === 'field-bound' && !refs.list.length) {
    refuse('binding-field', path, 'a field-bound block needs a field');
  }
  sortKeys(reader, refs.list);
  /** @type {BoundField[]} */ const boundFields = [];
  let type = apply(mapHas, MAIL_TYPES, [sourceType]) ? apply(mapGet, MAIL_TYPES, [sourceType]) : undefined;
  for (let i = 0; i < refs.list.length; i++) {
    const name = refs.list[i];
    const bound = apply(mapHas, fields, [name]) ? apply(mapGet, fields, [name]) : undefined;
    if (!bound) refuse('binding-field', path, `field ${name} is absent from the schema`);
    const value = resolveBlockValue({ id, type: sourceType, binding: { field: name } }, doc);
    if (value != null && !acceptsFieldValue(field(bound, 'type'), value)) {
      refuse('binding-value', path, `field ${name} has the wrong stored type`);
    }
    if (sourceType === 'counter' && typeof value === 'number' && name === field(field(block, 'binding'), 'field'))
      type = 'callout';
    append(boundFields, { field: cloneSpent(reader, bound), readonly: /** @type {const} */ (true),
      placeholder: value == null, ...(value != null && { value: cloneSpent(reader, value) }) });
  }
  const code = sourceType === 'code' && codePieces(content);
  if (code) type = 'callout';
  if (!type) return 'not sent in email';
  const level = field(content, 'level') ?? 2;
  const copy = field(content, 'heading') ?? field(content, 'text') ?? field(content, 'content')
    ?? field(content, 'label');
  if (sourceType === 'heading' && !refs.list.length && !apply(trim, text(copy), []) &&
    typeof level === 'number' && apply(isInteger, undefined, [level]) && level >= 1 && level <= 6) return 'no text yet';
  const fallback = fallbackFor(reader, sourceType, content, intent);
  return { id, type, sourceType, intent, content: code ? { text: code } : content, boundFields,
    ...(fallback && { fallback }) };
}

/** @param {Reader} reader @param {unknown} sourceType @param {DocValues} content @param {AuthorIntent} intent
 * @returns {Fallback | undefined} */
function fallbackFor(reader, sourceType, content, intent) {
  const fallbackKind = field(intent, 'fallbackKind');
  if (sourceType !== 'figure' && sourceType !== 'image') return fallbackKind ? { kind: fallbackKind } : undefined;
  const child = field(content, 'child');
  const media = isDataRecord(child) ? child : {};
  const fallback = { kind: fallbackKind ?? 'alt-text' };
  for (let i = 0; i < MEDIA_KEYS.length; i++) {
    const value = field(content, MEDIA_KEYS[i]) ?? field(media, MEDIA_KEYS[i]);
    if (value !== undefined) put(fallback, MEDIA_KEYS[i], cloneSpent(reader, value));
  }
  return fallback;
}

/** The nodes in reading groups, each group by priority, highest first, each comparison spent.
 * @param {Reader} reader @param {MailNode[]} nodes @returns {Chunk[]} */
export function stack(reader, nodes) {
  const groups = /** @type {Map<string | MailNode, Chunk>} */ (construct(SavedMap, []));
  /** @type {Chunk[]} */ const order = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i], readingGroup = field(node.intent, 'readingGroup');
    const key = readingGroup ?? node;
    if (!apply(mapHas, groups, [key])) {
      const made = { keepTogether: false, ...(readingGroup !== undefined && { readingGroup }), nodes: [] };
      apply(mapSet, groups, [key, made]);
      append(order, made);
    }
    const group = apply(mapGet, groups, [key]);
    append(group.nodes, node);
    group.keepTogether ||= field(node.intent, 'keepTogether') === true;
  }
  /** @type {Chunk[]} */ const chunks = [];
  for (let i = 0; i < order.length; i++) {
    const group = order[i];
    apply(sort, group.nodes, [(/** @type {MailNode} */ a, /** @type {MailNode} */ b) => {
      spend(reader, 1);
      return (field(b.intent, 'priority') ?? 0) - (field(a.intent, 'priority') ?? 0);
    }]);
    if (group.keepTogether) append(chunks, group);
    else for (let j = 0; j < group.nodes.length; j++) append(chunks, { ...group, nodes: [group.nodes[j]] });
  }
  return chunks;
}
