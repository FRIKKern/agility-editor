import { bindingFinding, fieldPath, isRecord, projectBlock } from '../model/binding.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {Block & { blocks?: ClipboardBlock[] }} ClipboardBlock */
/** @typedef {{ kind: 'agility-clipboard', version: 1, blocks: ClipboardBlock[] }} Envelope */
/** @typedef {{ cols: number, areas: Readonly<Record<string, Area>> }} WebGrid */
/**
 * @typedef {{ existingIds?: Iterable<string>, schema?: DocSchema, fieldMap?: Readonly<Record<string, string>>,
 *   detachMissing?: boolean, web?: WebGrid }} PasteOptions
 */
/** @typedef {{ blocks: ClipboardBlock[], places: Record<string, Place> }} PasteResult */

const KIND = 'agility-clipboard';
const VERSION = 1;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const BINDING_KEYS = new Set(['field', 'mode', 'fallback']);
const MODES = new Set(['text', 'rich', 'media', 'link', 'value']);

/** @param {string} reason @returns {never} */
function invalid(reason) {
  throw new TypeError(`Invalid Agility clipboard: ${reason}`);
}

/** @param {unknown} value @returns {value is string} */
function named(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** @param {object} record @param {string} key @returns {unknown} */
function dataProperty(record, key) {
  const slot = Object.getOwnPropertyDescriptor(record, key);
  if (!slot?.enumerable || !Object.hasOwn(slot, 'value')) invalid('expected an enumerable JSON data property');
  return slot.value;
}

/** Copy JSON data in stable key order without invoking accessors or toJSON.
 * @param {unknown} value @param {Set<object>} [ancestors] @returns {unknown}
 */
function jsonData(value, ancestors = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value))
    return value;
  if (typeof value !== 'object') invalid('expected a JSON value');
  const proto = Object.getPrototypeOf(value);
  const array = Array.isArray(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null)
    invalid('expected a plain JSON object or array');
  if (ancestors.has(value)) invalid('JSON data must be acyclic');
  if (ancestors.size >= 128) invalid('JSON data is nested too deeply');
  if (Object.getOwnPropertySymbols(value).length) invalid('JSON keys must be strings');

  ancestors.add(value);
  const keys = Object.getOwnPropertyNames(value);
  let result;
  if (array) {
    if (keys.length !== value.length + 1) invalid('expected a dense JSON array');
    result = Array.from({ length: value.length }, (_, i) => jsonData(dataProperty(value, String(i)), ancestors));
  } else {
    result = Object.fromEntries(keys.sort().map((key) => {
      if (UNSAFE.has(key)) invalid('unsafe JSON key');
      return [key, jsonData(dataProperty(value, key), ancestors)];
    }));
  }
  ancestors.delete(value);
  return result;
}

/** JSON.parse checks syntax first. Keep keys per object so escaped duplicates cannot be shadowed.
 * @param {string} raw
 */
function rejectDuplicateKeys(raw) {
  /** @type {Set<string>[]} */ const objects = [];
  for (const [token, member] of raw.matchAll(/("(?:[^"\\]|\\.)*")\s*:|"(?:[^"\\]|\\.)*"|[{}]/gs)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (member !== undefined) {
      const key = JSON.parse(member);
      const keys = objects.at(-1);
      if (keys.has(key)) invalid('duplicate JSON key');
      keys.add(key);
    }
  }
}

/** @param {unknown} binding */
function checkBinding(binding) {
  if (!isRecord(binding) || !fieldPath(binding.field) || Object.keys(binding).some((key) => !BINDING_KEYS.has(key))
    || (Object.hasOwn(binding, 'mode') && (typeof binding.mode !== 'string' || !MODES.has(binding.mode)))
    || (Object.hasOwn(binding, 'fallback') && typeof binding.fallback !== 'string'))
    invalid('malformed document field binding');
}

/** @param {unknown} blocks @param {Set<string>} ids */
function checkBlocks(blocks, ids) {
  if (!Array.isArray(blocks)) invalid('expected a block list');
  for (const block of blocks) {
    if (!isRecord(block) || !named(block.id) || !named(block.type) || block.type === 'section')
      invalid('expected a block with an id and type');
    if (ids.has(block.id)) invalid('duplicate block id');
    ids.add(block.id);
    if (Object.hasOwn(block, 'binding')) checkBinding(block.binding);
    if (Object.hasOwn(block, 'blocks')) checkBlocks(block.blocks, ids);
  }
}

/** @param {unknown} value @returns {Envelope} */
function checkedEnvelope(value) {
  const data = jsonData(value);
  if (!isRecord(data) || data.kind !== KIND || data.version !== VERSION || Object.keys(data).length !== 3
    || !Array.isArray(data.blocks) || !data.blocks.length)
    invalid('expected a v1 envelope with at least one block');
  checkBlocks(data.blocks, new Set());
  return /** @type {Envelope} */ (data);
}

/** Serialize Universal Blocks in reading order. The enclosing section owns arrangement, so only blocks travel.
 * @param {readonly ClipboardBlock[]} blocks @returns {string}
 */
export function serializeClipboard(blocks) {
  return JSON.stringify(checkedEnvelope({ kind: KIND, version: VERSION, blocks }));
}

/** Parse a clipboard string or throw a TypeError if its JSON or v1 payload is invalid.
 * @param {unknown} raw @returns {Envelope}
 */
export function parseClipboard(raw) {
  if (typeof raw !== 'string') invalid('expected JSON text');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    invalid('malformed JSON');
  }
  rejectDuplicateKeys(raw);
  return checkedEnvelope(data);
}

/** @param {ClipboardBlock} block @param {PasteOptions} options */
function pasteBinding(block, { schema, fieldMap, detachMissing }) {
  if (!block.binding) return block;
  const { field } = block.binding;
  if (fieldMap && Object.hasOwn(fieldMap, field)) {
    const target = fieldMap[field];
    if (!fieldPath(target)) invalid('invalid destination field path');
    block = { ...block, binding: { ...block.binding, field: target } };
  }
  if (!schema) return block;
  const finding = bindingFinding(block, schema, 'binding');
  if (!finding) return block;
  if (finding.code !== 'binding-field' || !detachMissing) invalid(finding.message);
  const { binding, ...standalone } = projectBlock(block, {});
  return standalone;
}

/** @param {ClipboardBlock[]} blocks @param {Set<string>} ids */
function reserveSourceIds(blocks, ids) {
  for (const block of blocks) {
    ids.add(block.id);
    if (block.blocks) reserveSourceIds(block.blocks, ids);
  }
}

/** @param {Area} area @param {number} cols @returns {Area} */
function clampArea(area, cols) {
  if (!Array.isArray(area) || area.length !== 4 || !Array.from(area).every(Number.isSafeInteger))
    invalid('expected four integer Web grid lines');
  const [top, left, bottom, right] = area;
  const row = Math.min(Number.MAX_SAFE_INTEGER - 1, Math.max(1, top));
  const col = Math.min(cols, Math.max(1, left));
  return [row, col, Math.max(row + 1, bottom), Math.min(cols + 1, Math.max(col + 1, right))];
}

/** Plan a paste from JSON or a parsed envelope. Supply every occupied destination id to reserve it.
 * A field map renames explicit paths. With a schema, absent fields require opting into detachment, which uses the
 * binding fallback if supplied. A present field must fit the block and mode. Without a schema, paths stay attached.
 * Optional Web areas are destination proposals for top-level blocks keyed by source id. Rows grow implicitly.
 * @param {unknown} payload @param {PasteOptions} [options]
 * @returns {PasteResult}
 */
export function normalizePaste(payload, options = {}) {
  const { blocks } = typeof payload === 'string' ? parseClipboard(payload) : checkedEnvelope(payload);
  const { existingIds, schema, detachMissing, web } = options;
  if (detachMissing && !schema) invalid('detaching missing bindings requires a destination schema');
  if (web && (!Number.isSafeInteger(web.cols) || web.cols < 1 || web.cols === Number.MAX_SAFE_INTEGER))
    invalid('expected a positive Web grid column count');

  const reserved = new Set(existingIds);
  reserveSourceIds(blocks, reserved);
  let next = 0;

  /** @param {ClipboardBlock} block @returns {ClipboardBlock} */
  function pasteBlock(block) {
    let id;
    do id = `paste-${++next}`; while (reserved.has(id));
    const result = pasteBinding({ ...block, id }, options);
    if (block.blocks) result.blocks = block.blocks.map(pasteBlock);
    return result;
  }

  /** @type {Record<string, Place>} */ const places = {};
  const pasted = blocks.map((block) => {
    const result = pasteBlock(block);
    if (web && Object.hasOwn(web.areas, block.id)) {
      places[result.id] = { area: clampArea(web.areas[block.id], web.cols) };
    }
    return result;
  });
  return { blocks: pasted, places };
}
