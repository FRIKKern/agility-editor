// Universal Blocks on the clipboard, as one versioned JSON envelope. Each call reads what it is handed once, as own
// data, through clipboard-read.js, and every built-in leaned on here is taken at load: a page that replaces an
// Array, String, Number, Math or JSON member, or plants a key on Object.prototype, changes no copy and no paste.
import { checkBinding, isRecord, pasteBinding, schemaTypes, withKey } from './clipboard-binding.js';
import { parseJson, rejectDuplicateKeys, serialize } from './clipboard-json.js';
import { ABSENT, copyJson, field, has, idsOf, invalid, isList, listOf, own, put, startCall } from './clipboard-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {Block & { blocks?: ClipboardBlock[] }} ClipboardBlock */
/** @typedef {{ kind: 'agility-clipboard', version: 1, blocks: ClipboardBlock[] }} Envelope */
/** @typedef {{ cols: number, areas: Readonly<Record<string, Area>> }} WebGrid */
/**
 * @typedef {{ existingIds?: readonly string[] | ReadonlySet<string>, schema?: DocSchema,
 *   fieldMap?: Readonly<Record<string, string>>, detachMissing?: boolean, web?: WebGrid }} PasteOptions
 */
/** @typedef {{ blocks: ClipboardBlock[], places: Record<string, Place> }} PasteResult */
/** @typedef {Record<string, unknown>} Rec */
/** @typedef {import('./clipboard-binding.js').Paste} Paste */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger, trim = String.prototype.trim, LAST = Number.MAX_SAFE_INTEGER;
const KIND = 'agility-clipboard';
const VERSION = 1;

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;

/** @param {number} a @param {number} b */
const min = (a, b) => a < b ? a : b;
/** @param {number} a @param {number} b */
const max = (a, b) => a > b ? a : b;

/** @param {unknown} blocks @param {Record<string, true>} ids */
function checkBlocks(blocks, ids) {
  if (!apply(isArray, undefined, [blocks])) invalid('expected a block list');
  const list = /** @type {unknown[]} */ (blocks);
  for (let i = 0; i < list.length; i++) {
    const block = list[i], id = isRecord(block) ? own(block, 'id') : undefined;
    if (!isRecord(block) || !named(id) || !named(own(block, 'type')) || own(block, 'type') === 'section')
      invalid('expected a block with an id and type');
    if (has(ids, id)) invalid('duplicate block id');
    put(ids, id, true);
    if (has(block, 'binding')) checkBinding(own(block, 'binding'));
    if (has(block, 'blocks')) checkBlocks(own(block, 'blocks'), ids);
  }
}

/** The envelope in a copy built here, checked. @param {unknown} data @returns {Envelope} */
function checked(data) {
  const blocks = isRecord(data) ? own(data, 'blocks') : undefined;
  if (!isRecord(data) || own(data, 'kind') !== KIND || own(data, 'version') !== VERSION
    || apply(ownKeys, undefined, [data]).length !== 3 || !apply(isArray, undefined, [blocks])
    || !(/** @type {unknown[]} */ (blocks)).length)
    invalid('expected a v1 envelope with at least one block');
  checkBlocks(blocks, { __proto__: null });
  return /** @type {Envelope} */ (/** @type {unknown} */ (data));
}

/** Serialize Universal Blocks in reading order. The enclosing section owns arrangement, so only blocks travel.
 * @param {readonly ClipboardBlock[]} blocks @returns {string}
 */
export function serializeClipboard(blocks) {
  /** @type {Rec} */ const data = {};
  put(data, 'blocks', copyJson(startCall(), blocks, 1, true));
  put(data, 'kind', KIND);
  put(data, 'version', VERSION);
  return serialize(checked(data));
}

/** @param {import('./clipboard-read.js').Call} call @param {unknown} raw @returns {Envelope} */
function parseWith(call, raw) {
  if (typeof raw !== 'string') invalid('expected JSON text');
  const data = parseJson(raw);
  rejectDuplicateKeys(raw);
  return checked(copyJson(call, data, 0, false));
}

/** Parse a clipboard string or throw a TypeError if its JSON or v1 payload is invalid.
 * @param {unknown} raw @returns {Envelope}
 */
export function parseClipboard(raw) {
  return parseWith(startCall(), raw);
}

/** @param {unknown[]} blocks @param {Record<string, true>} ids */
function reserveSourceIds(blocks, ids) {
  for (let i = 0; i < blocks.length; i++) {
    const block = /** @type {Rec} */ (blocks[i]), children = own(block, 'blocks');
    put(ids, /** @type {string} */ (own(block, 'id')), true);
    if (children) reserveSourceIds(/** @type {unknown[]} */ (children), ids);
  }
}

/** @param {import('./clipboard-read.js').Call} call @param {unknown} area @param {number} cols @returns {Area} */
function clampArea(call, area, cols) {
  const reason = 'expected four integer Web grid lines', lines = listOf(call, area, reason);
  if (lines.length !== 4) invalid(reason);
  for (let i = 0; i < 4; i++) if (!apply(isSafeInteger, undefined, [lines[i]])) invalid(reason);
  const top = /** @type {number} */ (lines[0]), left = /** @type {number} */ (lines[1]);
  const bottom = /** @type {number} */ (lines[2]), right = /** @type {number} */ (lines[3]);
  const row = min(LAST - 1, max(1, top)), col = min(cols, max(1, left));
  return [row, col, max(row + 1, bottom), min(cols + 1, max(col + 1, right))];
}

/** Plan a paste from JSON or a parsed envelope. Supply every occupied destination id, as a list or a Set, to
 * reserve it. A field map renames explicit paths. With a schema, absent fields require opting into detachment, which
 * uses the binding fallback if supplied. A present field must fit the block and mode. Without a schema, paths stay
 * attached. Optional Web areas are destination proposals for top-level blocks keyed by source id. Rows grow
 * implicitly. The payload and options are read once, as own data; what cannot be read so is refused.
 * @param {unknown} payload @param {PasteOptions} [options]
 * @returns {PasteResult}
 */
export function normalizePaste(payload, options) {
  const call = startCall();
  const { blocks } = typeof payload === 'string' ? parseWith(call, payload) : checked(copyJson(call, payload, 0, true));
  const reason = 'expected paste options as a record';
  if (options !== undefined && (options === null || typeof options !== 'object' || isList(call, options, reason)))
    invalid(reason);
  /** @param {unknown} from @param {string} key @param {string} what */
  const read = (from, key, what) => {
    const value = field(call, from, key, `unreadable ${what}`);
    return value === ABSENT ? undefined : value;
  };
  const schema = read(options, 'schema', 'paste options'), web = read(options, 'web', 'paste options');
  const detachMissing = read(options, 'detachMissing', 'paste options');
  const fieldMap = read(options, 'fieldMap', 'paste options');
  if (detachMissing && !schema) invalid('detaching missing bindings requires a destination schema');
  const cols = web ? read(web, 'cols', 'Web grid') : 1, areas = web ? read(web, 'areas', 'Web grid') : undefined;
  if (typeof cols !== 'number' || !apply(isSafeInteger, undefined, [cols]) || cols < 1 || cols === LAST)
    invalid('expected a positive Web grid column count');
  if (web && (areas === null || typeof areas !== 'object')) invalid('expected Web areas keyed by block id');
  const reserved = idsOf(call, read(options, 'existingIds', 'paste options'));
  reserveSourceIds(blocks, reserved);
  /** @type {Paste} */
  const paste = { call, fieldMap, types: schema ? schemaTypes(call, schema) : undefined,
    detachMissing: !!detachMissing };
  let next = 0;

  /** @param {Rec} block @returns {Rec} */
  function pasteBlock(block) {
    let id;
    do id = `paste-${++next}`; while (has(reserved, id));
    const result = pasteBinding(withKey(block, 'id', id), paste), children = own(block, 'blocks');
    if (children) {
      const list = /** @type {Rec[]} */ (children), pasted = [];
      for (let i = 0; i < list.length; i++) put(pasted, i, pasteBlock(list[i]));
      put(result, 'blocks', pasted);
    }
    return result;
  }

  /** @type {Record<string, Place>} */ const places = {};
  /** @type {ClipboardBlock[]} */ const pasted = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = /** @type {Rec} */ (/** @type {unknown} */ (blocks[i])), result = pasteBlock(block);
    const area = web ? field(call, areas, /** @type {string} */ (own(block, 'id')), 'unreadable Web areas') : ABSENT;
    if (area !== ABSENT) put(places, /** @type {string} */ (own(result, 'id')), { area: clampArea(call, area, cols) });
    put(pasted, i, result);
  }
  return { blocks: pasted, places };
}
