import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACES, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @import {Finding} from '../model/types.js' */
/** @import {Tier1SurfaceId} from '../model/surface-id.js' */
/** @typedef {Readonly<{ ready: boolean, rev: number | null, surfaces: readonly Tier1SurfaceId[],
 * blockers: readonly Readonly<Finding>[] }>} Verdict */

const MODES = { string: 'text', text: 'text', portableDoc: 'rich', image: 'media', url: 'link',
  boolean: 'value', number: 'value' };
const SLOTS = { title: ['text'], body: ['text', 'rich', 'value'], media: ['media'],
  caption: ['text'], action: ['link'], badge: ['text', 'value'] };
const named = (value) => typeof value === 'string' && value !== '' && value.trim() === value;
const revision = (value) => Number.isSafeInteger(value) && value >= 0;
const order = (a, b) => a < b ? -1 : Number(a > b);
const at = (path, key) => `${path}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;

function plain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function own(value, key) {
  const slot = value == null ? undefined : Object.getOwnPropertyDescriptor(value, key);
  if (slot && Object.hasOwn(slot, 'value')) return slot.value;
}

function snapshot(value, root, report) {
  let path = root;
  const copied = new WeakMap();
  function copy(data, here, depth = 0) {
    path = here;
    if (data == null || typeof data === 'string' || typeof data === 'boolean' || Number.isFinite(data)) return data;
    const list = Array.isArray(data);
    if (depth >= 128 || !(list ? Object.getPrototypeOf(data) === Array.prototype : plain(data))) throw new TypeError();
    const prior = copied.get(data);
    if (prior === null) throw new TypeError();
    if (prior) return prior;
    const length = list ? own(data, 'length') : 0;
    // Reject trailing holes before enumerating keys.
    if (length && !Object.hasOwn(data, length - 1)) throw new TypeError();
    const keys = Reflect.ownKeys(data);
    if (list && (keys.length !== length + 1 || keys.pop() !== 'length')) throw new TypeError();
    if (keys.some((key) => typeof key !== 'string')) throw new TypeError();
    if (!list) keys.sort();
    const next = list ? [] : Object.create(null);
    copied.set(data, null);
    for (const [index, key] of keys.entries()) {
      path = at(here, key);
      const slot = Object.getOwnPropertyDescriptor(data, key);
      if (list && key !== String(index) || !slot?.enumerable || !Object.hasOwn(slot, 'value')) throw new TypeError();
      Object.defineProperty(next, key, { value: copy(slot.value, path, depth + 1), enumerable: true });
    }
    copied.set(data, next);
    return next;
  }
  try {
    if (plain(value)) return copy(value, root);
  } catch { /* Use the last inspected path. */ }
  report('guard-data', path, 'Expected plain data with dense arrays');
  return null;
}

function indexFields(entries, report) {
  const fields = new Map();
  if (!Array.isArray(entries)) {
    report('field-schema', '/doc/fields', 'Expected a field table');
    return fields;
  }
  for (const [index, row] of entries.entries()) {
    const path = `/doc/fields/${index}`;
    const { name, type, title, required, value } = plain(row) ? row : Object.create(null);
    if (!fieldPath(name) || !isFieldType(type) || typeof title !== 'string' ||
      required !== undefined && typeof required !== 'boolean') report('field-schema', path, 'Invalid field');
    else if (fields.has(name)) report('field-duplicate', path, 'Duplicate field path');
    else {
      fields.set(name, { name, type, title });
      if (value == null ? required : !acceptsFieldValue(type, value))
        report('binding-value', path + '/value', 'Invalid field value');
    }
  }
  return fields;
}

function locked(record, path, report) {
  const { readOnly, derived, editable } = record;
  if ([readOnly, derived, editable].some((value) => value !== undefined && typeof value !== 'boolean'))
    report('projection-flag', path, 'Invalid projection flag');
  return readOnly === true || derived === true || editable === false;
}

function checkBindings(table, fields, elements, report) {
  if (!Array.isArray(table)) return report('binding-list', '/bindings', 'Expected a binding table');
  const seen = new Set();
  for (const [index, row] of table.entries()) {
    const path = `/bindings/${index}`;
    const id = own(row, 'elementId'), slot = own(row, 'slot');
    const element = elements.get(id);
    if (!element) report('binding-element', path + '/elementId', 'Unknown Element');
    else if (slot === undefined || typeof slot === 'string') {
      const key = JSON.stringify([id, slot]);
      if (seen.has(key)) report('binding-duplicate', path, 'Duplicate binding');
      seen.add(key);
    }
    checkBinding(row, slot, element?.type, path, fields, report);
  }
}

function checkBinding(row, slot, type, path, fields, report) {
  const modes = slot === undefined ? own(own(BLOCK_CONTRACTS, type), 'bindingModes')
    : typeof slot === 'string' && own(SLOTS, slot);
  if (slot !== undefined && !modes) report('binding-slot', path + '/slot', 'Invalid binding slot');
  const { field, mode, fallback } = plain(row) ? row : Object.create(null);
  const schema = fields.get(field);
  if (!schema) return report('binding-field', path + '/field', 'Unknown field');
  const block = { id: '', type: slot === undefined ? type ?? '' : '', binding: { field, mode, fallback } };
  const finding = bindingFinding(block, { type: '', fields: [schema] }, path);
  if (finding) report(finding.code, finding.path, finding.message);
  else if (modes && !modes.includes(MODES[schema.type]) || slot === undefined && type === 'section')
    report('binding-type', path, 'Incompatible Element field type');
}

function indexElements(blocks, path, inheritedLock, fields, report) {
  const elements = new Map();
  function visit(list, parent, inherited, items = false) {
    if (!Array.isArray(list)) return report('element-list', parent, 'Expected a list of Elements');
    for (const [index, block] of list.entries()) {
      const here = at(parent, index);
      if (!plain(block)) { report('element-shape', here, 'Invalid Element'); continue; }
      const { id, type, binding, slots } = block;
      if ((!items || id !== undefined) && (!named(id) || elements.has(id)) ||
        (!items || type !== undefined) && !named(type)) {
        report('element-shape', here, 'Invalid Element ID or type');
        continue;
      }
      const isLocked = locked(block, here, report) || inherited;
      if (id !== undefined) elements.set(id, { type, locked: isLocked });
      if (binding !== undefined) checkBinding(binding, undefined, type, here + '/binding', fields, report);
      if (slots !== undefined && !plain(slots)) report('binding-slot', here + '/slots', 'Invalid slots');
      for (const [record, base] of [[block, here], [slots, here + '/slots']]) {
        const names = record === block ? [...Object.keys(SLOTS), 'items'] : Object.keys(record ?? {});
        for (const slot of names) {
          const value = own(record, slot), attached = own(value, 'binding');
          if (attached !== undefined) checkBinding(attached, slot, type, at(base, slot), fields, report);
          if (slot === 'items' && value !== undefined) visit(value, base + '/items', isLocked, true);
        }
      }
      if (block.blocks !== undefined) visit(block.blocks, here + '/blocks', isLocked);
    }
  }
  visit(blocks, path, inheritedLock);
  return elements;
}

/**
 * Check { doc: { rev, fields }, bindings, surfaces }. Bindings target Web blocks.
 * Surfaces supply blocks, optional layoutMode and projection flags.
 * Write options are { ifRev, write: { surface, capability = 'fieldBinding', elementId? } }.
 * @param {unknown} input @param {unknown} [options] @returns {Verdict}
 */
export function evaluateSurfaceGuard(input, options = {}) {
  /** @type {Finding[]} */ const blockers = [];
  const report = (code, path, message) => { blockers.push(Object.freeze({ code, path, message })); };
  const data = snapshot(input, '', report), settings = snapshot(options, '/options', report);
  const doc = plain(data?.doc) ? data.doc : null;
  const rev = revision(doc?.rev) ? doc.rev + 0 : null;
  /** @type {Tier1SurfaceId[]} */ const surfaces = [];
  if (data) {
    if (rev === null) report('revision-invalid', '/doc/rev', 'Invalid revision');
    const write = settings?.write, ifRev = settings?.ifRev;
    if ((ifRev !== undefined || write !== undefined) && !revision(ifRev))
      report('revision-invalid', '/options/ifRev', 'Invalid revision fence');
    else if (ifRev !== undefined && ifRev !== rev)
      report('revision-mismatch', '/options/ifRev', 'Expected the current revision');
    const fields = indexFields(doc?.fields, report), map = plain(data.surfaces) ? data.surfaces : null;
    if (!map || Object.keys(map).some((key) => !isTier1Surface(key))) report('surface-map', '/surfaces', 'Invalid map');
    const conflict = map && Object.hasOwn(map, 'mail') && Object.hasOwn(map, 'email');
    if (conflict) report('surface-alias-conflict', '/surfaces/email', 'Supply one Email entry');
    const source = own(write, 'surface'), target = isTier1Surface(source) && normalizeSurfaceId(source);
    if (write !== undefined && !target) report('write-surface', '/options/write/surface', 'Invalid write source');
    for (const surface of TIER1_SURFACE_IDS) {
      const path = `/surfaces/${surface}`;
      if (surface === 'email' && conflict) continue;
      const entry = surface === 'email' ? map?.mail ?? map?.email : map?.[surface];
      if (!plain(entry)) { report('surface-shape', path, 'Expected a surface record'); continue; }
      surfaces.push(surface);
      const { layoutMode, blocks } = entry, profile = TIER1_SURFACES[surface];
      if (layoutMode !== undefined && layoutMode !== profile.layoutMode)
        report('surface-layout', path + '/layoutMode', 'Incompatible layout');
      const isLocked = locked(entry, path, report);
      const elements = indexElements(blocks, path + '/blocks', isLocked, fields, report);
      if (surface === 'web') checkBindings(data.bindings, fields, elements, report);
      if (target === surface) {
        const { capability: requested, elementId: id } = write;
        const capability = requested === undefined ? 'fieldBinding' : requested;
        const element = elements.get(id);
        if (typeof capability !== 'string' || own(profile.capabilities, capability) !== true)
          report('write-capability', '/options/write/capability', 'Unsupported capability');
        if (id !== undefined && !element) report('write-element', '/options/write/elementId', 'Unknown Element');
        if (isLocked || element?.locked) report('projection-read-only', path, 'Read-only source');
      }
    }
  }
  blockers.sort((a, b) => order(a.path, b.path) || order(a.code, b.code) || order(a.message, b.message));
  return Object.freeze({ ready: blockers.length === 0, rev, surfaces: Object.freeze(surfaces),
    blockers: Object.freeze(blockers) });
}

/** @param {unknown} input @param {unknown} [options] @returns {Verdict} */
export function assertSurfacePublishReady(input, options) {
  const verdict = evaluateSurfaceGuard(input, options);
  if (!verdict.ready) throw Object.assign(new TypeError(summarizeGuardBlockers(verdict)), {
    code: verdict.blockers[0].code, findings: verdict.blockers,
  });
  return verdict;
}

/** @param {Verdict} verdict @returns {string} */
export function summarizeGuardBlockers(verdict) {
  return verdict.blockers.map(({ code, path, message }) =>
    `[${code}] ${JSON.stringify(path || '/').slice(1, -1)} - ${message}`).join('\n');
}
