// The portable envelope, beside page code that may replace an Array, String, Set, Object or JSON member or plant an
// Object.prototype getter: a call copies the caller's envelope, document or options once as plain JSON data
// (portable-envelope-read.js), within a step budget, and checks and writes only that copy with built-ins taken at load.
import { fieldPath, isFieldType, validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';
import { canonicalJSON, isList, push, put, reader, sorted } from './portable-envelope-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {Record<string, unknown>} RecordData */
/** @typedef {{ web: RecordData, mail?: RecordData, tui?: RecordData }} SurfaceManifest */
/** @typedef {{ version: 1, doc: RecordData, schema: DocSchema, values: DocValues, surfaces: SurfaceManifest }}
 * Envelope
 */
/** @typedef {Partial<Omit<Envelope, 'doc'>>} EnvelopeOptions */
/** @typedef {{ ids: Set<string>, schema: DocSchema, values: DocValues }} ValidationContext */

const SavedSet = Set, SavedTypeError = TypeError, SavedJSON = JSON, SavedObject = Object, SavedString = String;
const apply = Reflect.apply, construct = Reflect.construct, create = SavedObject.create, keysOf = SavedObject.keys;
const hasOwn = SavedObject.hasOwn, parse = SavedJSON.parse;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;
const trim = SavedString.prototype.trim, indexOf = SavedString.prototype.indexOf, slice = SavedString.prototype.slice;

const VERSION = 1;
const TIER_ONE = construct(SavedSet, [['web', 'mail', 'tui']]);

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
function finding(code, path, message) {
  return { code, path, message };
}

/** A copied record: every object in a copy is a list or a record with no prototype.
 * @param {unknown} value @returns {value is RecordData} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** @param {object} value @param {string} key */
const owns = (value, key) => apply(hasOwn, undefined, [value, key]);

/** @param {unknown} value @returns {value is string} */
function nonempty(value) {
  return typeof value === 'string' && apply(trim, value, []).length > 0;
}

/** @param {Set<unknown>} set @param {unknown} value */
const has = (set, value) => apply(setHas, set, [value]);

/** @param {Finding[]} out @param {Finding[]} more */
function append(out, more) {
  for (let i = 0; i < more.length; i++) push(out, more[i]);
  return out;
}

/** A copy's record with `type` set, on no prototype. @param {RecordData} record @param {unknown} type */
function typed(record, type) {
  /** @type {RecordData} */ const to = create(null);
  const keys = keysOf(record);
  for (let i = 0; i < keys.length; i++) put(to, keys[i], record[keys[i]]);
  put(to, 'type', type);
  return to;
}

/** @param {unknown} schema @returns {Finding | undefined} */
function schemaFinding(schema) {
  if (!isRecord(schema) || !nonempty(schema.type) || !isList(schema.fields))
    return finding('field-schema', 'schema', 'expected a Document Field schema with a type and field list');

  const names = construct(SavedSet, []), fields = /** @type {unknown[]} */ (schema.fields);
  /** @type {string[]} */ const order = [];
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index], path = `schema.fields[${index}]`;
    if (!isRecord(field) || typeof field.title !== 'string' || !isFieldType(field.type)
      || (owns(field, 'required') && typeof field.required !== 'boolean'))
      return finding('field-schema', path, 'a field needs a supported type, title and valid required flag');
    if (!fieldPath(field.name) || has(names, field.name))
      return finding('field-schema', `${path}.name`, 'a field needs a safe, unique path');
    apply(setAdd, names, [field.name]);
    push(order, /** @type {string} */ (field.name));
  }
  for (let i = 0; i < order.length; i++) {
    const parts = fieldPath(order[i]);
    let prefix = parts[0];
    for (let index = 1; index < parts.length; index++) {
      if (has(names, prefix))
        return finding('field-schema', 'schema.fields', 'a field path cannot extend another field path');
      prefix += `.${parts[index]}`;
    }
  }
}

/** @param {RecordData} section @param {string} at @returns {Finding[]} */
function placementFindings(section, at) {
  /** @type {Finding[]} */ const out = [];
  if (!isRecord(section.layout) || section.layout.mode !== 'place' || !isList(section.blocks)) return out;
  for (let i = 0; i < section.blocks.length; i++) if (!isRecord(section.blocks[i])) return out;
  try {
    const issues = validateSection(/** @type {never} */ (typed(section, 'section')));
    for (let i = 0; i < issues.length; i++) push(out, { ...issues[i], path: `${at}.${issues[i].path}` });
    return out;
  } catch {
    return [finding('layout', `${at}.layout`, 'malformed place layout')];
  }
}

/**
 * @param {unknown} list @param {string} path @param {ValidationContext} context
 * @param {boolean} [sections] @returns {Finding[]}
 */
function listFindings(list, path, context, sections = false) {
  if (!isList(list)) return [finding('blocks', path, 'expected a list of blocks')];
  /** @type {Finding[]} */ const out = [];
  for (let i = 0; i < list.length; i++) append(out, blockFindings(list[i], `${path}[${i}]`, context, sections));
  return out;
}

/**
 * @param {unknown} block @param {string} at @param {ValidationContext} context
 * @param {boolean} [section] @returns {Finding[]}
 */
function blockFindings(block, at, context, section = false) {
  if (!isRecord(block) || !nonempty(block.id))
    return [finding('block', at, 'a block needs an id')];

  const { ids, schema, values } = context;
  /** @type {Finding[]} */ const out = [];
  const type = section && !owns(block, 'type') ? 'section' : block.type;
  if (!nonempty(type) || (section && type !== 'section'))
    push(out, finding('block-type', `${at}.type`, 'expected a block type matching its document position'));
  if (has(ids, block.id)) push(out, finding('block-id', `${at}.id`, 'block ids must be unique in the document'));
  apply(setAdd, ids, [block.id]);

  if (owns(block, 'binding')) {
    if (!isRecord(block.binding)) push(out, finding('binding', `${at}.binding`, 'expected a field binding'));
    else {
      const bound = /** @type {BindingBlock} */ (/** @type {unknown} */ (typed(block, type)));
      const issues = validateBindings({ blocks: [bound] }, values, schema);
      for (let i = 0; i < issues.length; i++) {
        const path = issues[i].path, from = apply(indexOf, path, ['blocks[0]']);
        push(out, { ...issues[i], path: from < 0 ? path
          : `${apply(slice, path, [0, from])}${at}${apply(slice, path, [from + 9])}` });
      }
    }
  }
  if (type === 'section' || owns(block, 'blocks')) append(out, listFindings(block.blocks, `${at}.blocks`, context));
  if (type === 'section') append(out, placementFindings(block, at));
  return out;
}

/** @param {unknown} surfaces @returns {Finding[]} */
function surfaceFindings(surfaces) {
  if (!isRecord(surfaces) || !owns(surfaces, 'web') || !isRecord(surfaces.web))
    return [finding('web-surface', 'surfaces.web', 'the canonical web profile is required')];

  /** @type {Finding[]} */ const out = [];
  const keys = sorted(keysOf(surfaces));
  for (let i = 0; i < keys.length; i++) {
    if (!has(TIER_ONE, keys[i]) || !isRecord(surfaces[keys[i]]))
      push(out, finding('surface-profile', `surfaces.${keys[i]}`, 'expected a Tier-1 surface profile object'));
  }
  return out;
}

/** The findings for a copied envelope. @param {unknown} envelope @returns {Finding[]} */
function envelopeFindings(envelope) {
  if (!isRecord(envelope)) return [finding('envelope', '', 'expected an envelope object')];
  if (envelope.version !== VERSION)
    return [finding('envelope-version', 'version', 'unsupported portable envelope version')];

  const { doc, schema, values, surfaces } = envelope;
  const out = surfaceFindings(surfaces);
  const schemaIssue = schemaFinding(schema);
  if (schemaIssue) push(out, schemaIssue);
  if (!isRecord(values)) push(out, finding('field-values', 'values', 'expected a Document Field values object'));
  if (!isRecord(doc) || (owns(doc, 'blocks') && owns(doc, 'sections'))) {
    push(out, finding('web-document', 'doc', 'expected a Web document with one block or section list'));
  } else if (!schemaIssue && isRecord(values)) {
    const ids = /** @type {Set<string>} */ (construct(SavedSet, []));
    const context = { ids, schema: /** @type {DocSchema} */ (schema), values };
    if (doc.type === 'section') append(out, blockFindings(doc, 'doc', context));
    else if (owns(doc, 'sections')) append(out, listFindings(doc.sections, 'doc.sections', context, true));
    else append(out, listFindings(doc.blocks, 'doc.blocks', context));
  }
  return out;
}

/** Return an empty list for a valid v1 envelope. The envelope is read once, as own data.
 * @param {unknown} envelope @returns {Finding[]}
 */
export function validateEnvelope(envelope) {
  const copied = reader().copy(envelope, '', 0);
  return copied.finding ? [copied.finding] : envelopeFindings(copied.value);
}

/** @param {Finding} issue */
function invalid(issue) {
  return construct(SavedTypeError, [`Invalid portable envelope at ${issue.path || '(root)'}: ${issue.message}`]);
}

/** @param {Finding[]} issues @param {unknown} envelope */
function written(issues, envelope) {
  if (issues.length) throw invalid(issues[0]);
  return canonicalJSON(envelope);
}

/** Serialize a Web document with optional schema, values and surfaces, or reserialize a parsed envelope.
 * The default is an empty page schema and values object with the canonical web profile declared. The document
 * and options are read once each, as own data, even when one holds the other.
 * @param {unknown} doc @param {EnvelopeOptions} [opts] @returns {string}
 */
export function serializeEnvelope(doc, opts) {
  const r = reader(), whole = opts === undefined ? r.shape(doc) : null;
  /** @param {string} key */
  const lists = (key) => { for (let i = 0; i < whole.keys.length; i++) if (whole.keys[i] === key) return true; };
  if (whole && whole.plain && !whole.list && lists('doc') && !lists('blocks') && !lists('sections')) {
    const copied = r.copy(doc, '', 0);
    if (copied.finding) throw invalid(copied.finding);
    return written(envelopeFindings(copied.value), copied.value);
  }
  /** @type {RecordData} */ let options = create(null);
  if (opts !== undefined) {
    const read = r.shape(opts);
    if (!read || !read.plain || read.list) throw invalid(finding('envelope', 'opts', 'expected an options object'));
    const copied = r.copy(opts, 'opts', 0);
    if (copied.finding) throw invalid(copied.finding);
    options = /** @type {RecordData} */ (copied.value);
  }
  const body = r.copy(doc, 'doc', 1);
  if (body.finding) throw invalid(body.finding);
  /** @type {RecordData} */ const envelope = create(null);
  const { schema, values, surfaces, version } = options;
  put(envelope, 'version', version === undefined ? VERSION : version);
  put(envelope, 'doc', body.value);
  put(envelope, 'schema', schema === undefined ? { __proto__: null, type: 'page', fields: [] } : schema);
  put(envelope, 'values', values === undefined ? create(null) : values);
  put(envelope, 'surfaces', surfaces === undefined ? { __proto__: null, web: create(null) } : surfaces);
  return written(envelopeFindings(envelope), envelope);
}

/** Parse a JSON string and reject an invalid envelope before returning its data.
 * @param {unknown} raw @returns {Envelope}
 */
export function parseEnvelope(raw) {
  if (typeof raw !== 'string') throw construct(SavedTypeError, ['Expected portable envelope JSON text']);
  const envelope = apply(parse, SavedJSON, [raw]);
  const issues = validateEnvelope(envelope);
  if (issues.length) throw invalid(issues[0]);
  return envelope;
}
