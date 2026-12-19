// The source half of the publish checklist: the document, schema and field values copied once per call through the
// call's reader (publish-checklist-read.js), the authored view the planner and the web audit read, and the
// findings they return, read back as own data. Lists are walked by index and no live Array or String member runs.
import { planSurfaceBuild } from '../ops/surface-plan.js';
import { auditUniversalA11y } from './a11y-audit.js';
import { append, finding, invalid, items, text } from './publish-checklist-read.js';

/** @typedef {import('./publish-checklist-read.js').Reader} Reader */
/** @typedef {import('./publish-checklist-read.js').Finding} Finding */
/** @typedef {{ docId: unknown, doc: Record<string, unknown>, schema: unknown, values: Record<string, unknown> }}
 * Source */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, isArray = Array.isArray, hasOwn = Object.hasOwn;
const create = Object.create, charCodeAt = String.prototype.charCodeAt, slice = String.prototype.slice;
const SavedTypeError = TypeError;

/** @param {object} value @param {string} key */
const owns = (value, key) => apply(hasOwn, undefined, [value, key]);
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const object = (value) => value !== null && typeof value === 'object';

/** Whether two of our copies hold the same JSON, keys in their (sorted) order. @param {unknown} a @param {unknown} b
 * @returns {boolean} */
function same(a, b) {
  if (!object(a) || !object(b)) return a === b;
  const list = apply(isArray, undefined, [a]);
  if (list !== apply(isArray, undefined, [b])) return false;
  const keys = apply(ownKeys, undefined, [a]), other = apply(ownKeys, undefined, [b]);
  if (keys.length !== other.length) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]);
    if (key !== other[i] || (key !== 'length' || !list) && !same(a[key], b[key])) return false;
  }
  return true;
}

/** A dotted field name cut at each `.`. @param {string} name */
function parts(name) {
  /** @type {string[]} */ const out = [];
  let start = 0;
  for (let i = 0; i <= name.length; i++) {
    if (i < name.length && apply(charCodeAt, name, [i]) !== 46) continue;
    append(out, apply(slice, name, [start, i]));
    start = i + 1;
  }
  return out;
}

/** @param {Reader} read @param {unknown} input @returns {Source} */
export function readSource(read, input) {
  const doc = read.copy(read.own(input, 'doc'), 'doc', invalid);
  const schema = read.copy(read.own(input, 'schema'), 'schema', invalid);
  const fields = read.own(doc, 'fields');
  const values = read.copy(read.has(input, 'values') ? read.own(input, 'values') : fields, 'values', invalid);
  if (!read.record(doc) || !read.record(values)) invalid('source', 'expected a document and field value record');
  if (owns(doc, 'fields') && !same(fields, values)) {
    invalid('doc.fields', 'embedded and explicit field values must agree');
  }
  return { docId: read.own(input, 'docId'), doc: /** @type {Record<string, unknown>} */ (doc), schema,
    values: /** @type {Record<string, unknown>} */ (values) };
}

/** @param {Record<string, unknown>} doc */
export function authoredView(doc) {
  if (!owns(doc, 'sections') || owns(doc, 'blocks')) return doc;
  const sections = doc.sections;
  if (!apply(isArray, undefined, [sections])) return { ...doc, blocks: sections };
  const list = /** @type {unknown[]} */ (sections), blocks = [];
  for (let i = 0; i < list.length; i++) {
    const section = list[i];
    append(blocks, object(section) && !apply(isArray, undefined, [section]) && !owns(section, 'type')
      ? { ...section, type: 'section' } : section);
  }
  return { ...doc, blocks };
}

// The planner walks section children. Give it all authored blocks, including children of other block types.
/** @param {unknown} blocks @param {unknown[]} [out] */
function flattenBlocks(blocks, out = []) {
  if (!apply(isArray, undefined, [blocks])) return blocks;
  const list = /** @type {unknown[]} */ (blocks);
  for (let i = 0; i < list.length; i++) {
    const block = list[i];
    if (object(block) && !apply(isArray, undefined, [block]) && owns(block, 'blocks')
      && apply(isArray, undefined, [block.blocks])) {
      append(out, { ...block, blocks: [] });
      flattenBlocks(block.blocks, out);
    } else append(out, block);
  }
  return out;
}

/** @param {Reader} read @param {Record<string, unknown>} view @param {unknown} schema @param {unknown} values */
export function bindingIssues(read, view, schema, values) {
  const plan = planSurfaceBuild(/** @type {never} */ ({ blocks: flattenBlocks(view.blocks) }),
    /** @type {never} */ ({ surfaces: ['web'], schema, values }));
  const diagnostics = items(read, read.own(plan, 'diagnostics')) ?? [], required = items(read,
    read.own(plan, 'requiredFields')) ?? [];
  /** @type {Finding[]} */ const issues = [];
  for (let i = 0; i < diagnostics.length; i++) {
    const at = diagnostics[i];
    append(issues, finding(/** @type {string} */ (read.own(at, 'code')), /** @type {string} */ (read.own(at,
      'path')), /** @type {string} */ (read.own(at, 'message'))));
  }
  /** @type {Record<string, true>} */ const seen = create(null);
  for (let i = 0; i < required.length; i++) {
    const field = /** @type {string} */ (read.own(required[i], 'field'));
    if (typeof field !== 'string' || owns(seen, field)) continue;
    seen[field] = true;
    const names = parts(field);
    /** @type {unknown} */ let value = values;
    for (let j = 0; j < names.length; j++) value = read.own(value, names[j]);
    const path = `values.${field}`;
    let reported = false;
    for (let j = 0; j < issues.length; j++) if (issues[j].path === path) reported = true;
    if (value == null && !reported)
      append(issues, finding('binding-value-missing', path, 'Store a live value for this referenced field.'));
  }
  return issues;
}

/** @param {Reader} read @param {unknown} blocks @returns {unknown} */
function withFieldNamespace(read, blocks) {
  if (!apply(isArray, undefined, [blocks])) return blocks;
  const list = /** @type {unknown[]} */ (blocks), out = [];
  for (let i = 0; i < list.length; i++) {
    const block = list[i];
    if (!read.record(block)) { append(out, block); continue; }
    const item = /** @type {Record<string, unknown>} */ (block);
    const binding = /** @type {object} */ (read.own(item, 'binding')), field = read.own(binding, 'field');
    append(out, { ...item, ...(typeof field === 'string' && { binding: { ...binding, field: `values.${field}` } }),
      ...(owns(item, 'blocks') && { blocks: withFieldNamespace(read, item.blocks) }) });
  }
  return out;
}

/** @param {Reader} read @param {Record<string, unknown>} view @param {unknown} schema @param {unknown} values */
export function webAccessibility(read, view, schema, values) {
  // Keep document properties distinct from field names when the audit reads values from its root.
  const doc = { values, blocks: withFieldNamespace(read, read.own(view, 'blocks')), focusTrap: read.own(view,
    'focusTrap') };
  const fields = object(schema) ? read.own(schema, 'fields') : undefined;
  if (!apply(isArray, undefined, [fields])) throw new SavedTypeError('schema.fields: expected a list');
  const list = /** @type {unknown[]} */ (fields), named = [];
  for (let i = 0; i < list.length; i++) {
    const field = list[i];
    append(named, { .../** @type {object} */ (field), name: `values.${text(read.own(field, 'name'))}` });
  }
  const audit = auditUniversalA11y(/** @type {never} */ (doc), /** @type {never} */ ({ schema: { fields: named } }));
  const found = items(read, read.own(audit, 'issues')) ?? [];
  /** @type {Finding[]} */ const issues = [];
  for (let i = 0; i < found.length; i++) {
    const blockId = read.own(found[i], 'blockId');
    append(issues, finding(/** @type {string} */ (read.own(found[i], 'code')),
      blockId === null ? 'doc' : `doc.blocks.${text(blockId)}`, /** @type {string} */ (read.own(found[i], 'message'))));
  }
  return issues;
}
