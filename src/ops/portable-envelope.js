import { fieldPath, isFieldType, isRecord, validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';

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

const VERSION = 1;
const TIER_ONE = new Set(['web', 'mail', 'tui']);

function finding(code, path, message) {
  return { code, path, message };
}

/** @param {unknown} value @returns {value is RecordData} */
function isPlainRecord(value) {
  return isRecord(value) && [null, Object.prototype].includes(Object.getPrototypeOf(value));
}

/** @param {unknown} value @returns {value is string} */
function nonempty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Check plain JSON data before reading any supplied property. Shared subtrees are allowed.
 * @param {unknown} value @param {string} path @param {Set<object>} [ancestors] @returns {Finding | undefined}
 */
function jsonFinding(value, path, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return;
  const array = Array.isArray(value);
  if (!(array ? Object.getPrototypeOf(value) === Array.prototype : isPlainRecord(value)))
    return finding('envelope-json', path, 'expected plain JSON data');
  const object = /** @type {object} */ (value);
  if (ancestors.has(object)) return finding('envelope-json', path, 'cyclic data cannot be serialized');

  const keys = Object.getOwnPropertyNames(object);
  if (Object.getOwnPropertySymbols(object).length || (array && keys.length !== value.length + 1))
    return finding('envelope-json', path, 'expected string-keyed data or a dense array');

  if (!array) keys.sort();
  ancestors.add(object);
  for (let index = 0; index < (array ? value.length : keys.length); index++) {
    const key = array ? String(index) : keys[index];
    const at = array ? `${path}[${key}]` : path ? `${path}.${key}` : key;
    const slot = Object.getOwnPropertyDescriptor(object, key);
    if (!slot?.enumerable || !Object.hasOwn(slot, 'value'))
      return finding('envelope-json', at, 'expected an enumerable data property');
    const issue = jsonFinding(slot.value, at, ancestors);
    if (issue) return issue;
  }
  ancestors.delete(object);
}

/** Emit sorted members directly so integer-like keys follow the same string order as all other keys.
 * @param {unknown} data @returns {string}
 */
function canonicalJSON(data) {
  if (Array.isArray(data)) return `[${data.map(canonicalJSON).join(',')}]`;
  if (!isPlainRecord(data)) return JSON.stringify(data);
  const members = Object.keys(data).sort().map((key) => `${JSON.stringify(key)}:${canonicalJSON(data[key])}`);
  return `{${members.join(',')}}`;
}

/** @param {unknown} schema @returns {Finding | undefined} */
function schemaFinding(schema) {
  if (!isPlainRecord(schema) || !nonempty(schema.type) || !Array.isArray(schema.fields))
    return finding('field-schema', 'schema', 'expected a Document Field schema with a type and field list');

  const names = new Set();
  for (const [index, field] of schema.fields.entries()) {
    const path = `schema.fields[${index}]`;
    if (!isPlainRecord(field) || typeof field.title !== 'string' || !isFieldType(field.type)
      || (Object.hasOwn(field, 'required') && typeof field.required !== 'boolean'))
      return finding('field-schema', path, 'a field needs a supported type, title and valid required flag');
    if (!fieldPath(field.name) || names.has(field.name))
      return finding('field-schema', `${path}.name`, 'a field needs a safe, unique path');
    names.add(field.name);
  }
  for (const name of names) {
    const parts = fieldPath(name);
    for (let index = 1; index < parts.length; index++) {
      if (names.has(parts.slice(0, index).join('.')))
        return finding('field-schema', 'schema.fields', 'a field path cannot extend another field path');
    }
  }
}

/** @param {RecordData} section @param {string} at @returns {Finding[]} */
function placementFindings(section, at) {
  if (!isPlainRecord(section.layout) || section.layout.mode !== 'place') return [];
  if (!Array.isArray(section.blocks) || !section.blocks.every(isPlainRecord)) return [];
  try {
    return validateSection({ ...section, type: 'section' })
      .map((issue) => ({ ...issue, path: `${at}.${issue.path}` }));
  } catch {
    return [finding('layout', `${at}.layout`, 'malformed place layout')];
  }
}

/**
 * @param {unknown} list @param {string} path @param {ValidationContext} context
 * @param {boolean} [sections] @returns {Finding[]}
 */
function listFindings(list, path, context, sections = false) {
  if (!Array.isArray(list)) return [finding('blocks', path, 'expected a list of blocks')];
  return list.flatMap((block, index) => blockFindings(block, `${path}[${index}]`, context, sections));
}

/**
 * @param {unknown} block @param {string} at @param {ValidationContext} context
 * @param {boolean} [section] @returns {Finding[]}
 */
function blockFindings(block, at, context, section = false) {
  if (!isPlainRecord(block) || !nonempty(block.id))
    return [finding('block', at, 'a block needs an id')];

  const { ids, schema, values } = context;
  const out = [];
  const type = section && !Object.hasOwn(block, 'type') ? 'section' : block.type;
  if (!nonempty(type) || (section && type !== 'section'))
    out.push(finding('block-type', `${at}.type`, 'expected a block type matching its document position'));
  if (ids.has(block.id)) out.push(finding('block-id', `${at}.id`, 'block ids must be unique in the document'));
  ids.add(block.id);

  if (Object.hasOwn(block, 'binding')) {
    if (!isPlainRecord(block.binding)) out.push(finding('binding', `${at}.binding`, 'expected a field binding'));
    else {
      const bound = /** @type {BindingBlock} */ ({ ...block, type });
      for (const issue of validateBindings({ blocks: [bound] }, values, schema))
        out.push({ ...issue, path: issue.path.replace('blocks[0]', at) });
    }
  }
  if (type === 'section' || Object.hasOwn(block, 'blocks'))
    out.push(...listFindings(block.blocks, `${at}.blocks`, context));
  if (type === 'section') out.push(...placementFindings(block, at));
  return out;
}

/** @param {unknown} surfaces @returns {Finding[]} */
function surfaceFindings(surfaces) {
  if (!isPlainRecord(surfaces) || !Object.hasOwn(surfaces, 'web') || !isPlainRecord(surfaces.web))
    return [finding('web-surface', 'surfaces.web', 'the canonical web profile is required')];

  const out = [];
  for (const surface of Object.keys(surfaces).sort()) {
    if (!TIER_ONE.has(surface) || !isPlainRecord(surfaces[surface]))
      out.push(finding('surface-profile', `surfaces.${surface}`, 'expected a Tier-1 surface profile object'));
  }
  return out;
}

/** Return an empty list for a valid v1 envelope.
 * @param {unknown} envelope @returns {Finding[]}
 */
export function validateEnvelope(envelope) {
  const dataIssue = jsonFinding(envelope, '');
  if (dataIssue) return [dataIssue];
  if (!isPlainRecord(envelope)) return [finding('envelope', '', 'expected an envelope object')];
  if (envelope.version !== VERSION)
    return [finding('envelope-version', 'version', 'unsupported portable envelope version')];

  const { doc, schema, values, surfaces } = envelope;
  const out = surfaceFindings(surfaces);
  const schemaIssue = schemaFinding(schema);
  if (schemaIssue) out.push(schemaIssue);
  if (!isPlainRecord(values)) out.push(finding('field-values', 'values', 'expected a Document Field values object'));
  if (!isPlainRecord(doc) || (Object.hasOwn(doc, 'blocks') && Object.hasOwn(doc, 'sections'))) {
    out.push(finding('web-document', 'doc', 'expected a Web document with one block or section list'));
  } else if (!schemaIssue && isPlainRecord(values)) {
    const context = { ids: new Set(), schema: /** @type {DocSchema} */ (schema), values };
    if (doc.type === 'section') out.push(...blockFindings(doc, 'doc', context));
    else if (Object.hasOwn(doc, 'sections')) out.push(...listFindings(doc.sections, 'doc.sections', context, true));
    else out.push(...listFindings(doc.blocks, 'doc.blocks', context));
  }
  return out;
}

/** @param {Finding} issue */
function invalid(issue) {
  return new TypeError(`Invalid portable envelope at ${issue.path || '(root)'}: ${issue.message}`);
}

/** Serialize a Web document with optional schema, values and surfaces, or reserialize a parsed envelope.
 * The default is an empty page schema and values object with the canonical web profile declared.
 * @param {unknown} doc @param {EnvelopeOptions} [opts] @returns {string}
 */
export function serializeEnvelope(doc, opts) {
  let envelope;
  if (opts === undefined && isPlainRecord(doc) && Object.hasOwn(doc, 'doc')
    && !Object.hasOwn(doc, 'blocks') && !Object.hasOwn(doc, 'sections')) {
    envelope = doc;
  } else {
    const options = opts === undefined ? {} : opts;
    if (!isPlainRecord(options)) throw invalid(finding('envelope', 'opts', 'expected an options object'));
    const dataIssue = jsonFinding(options, 'opts');
    if (dataIssue) throw invalid(dataIssue);
    const { schema = { type: 'page', fields: [] }, values = {}, surfaces = { web: {} }, version = VERSION } = options;
    envelope = { version, doc, schema, values, surfaces };
  }
  const [issue] = validateEnvelope(envelope);
  if (issue) throw invalid(issue);
  return canonicalJSON(envelope);
}

/** Parse a JSON string and reject any invalid envelope before returning its data.
 * @param {unknown} raw @returns {Envelope}
 */
export function parseEnvelope(raw) {
  if (typeof raw !== 'string') throw new TypeError('Expected portable envelope JSON text');
  const envelope = JSON.parse(raw);
  const [issue] = validateEnvelope(envelope);
  if (issue) throw invalid(issue);
  return envelope;
}
