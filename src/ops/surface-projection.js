import { acceptsFieldValue, fieldPath, resolveBlockValue } from '../model/binding.js';
import { getBlockRoleMapping } from '../model/block-roles.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS, TIER1_SURFACES } from '../model/surface-id.js';

const freeze = Object.freeze;
const named = (value) => typeof value === 'string' && value.trim().length > 0;
const modes = ['text', 'rich', 'media', 'link', 'value'];
const slotNames = ['title', 'body', 'media', 'caption', 'action', 'badge', 'items'];
const roleAliases = new Map([
  ['text', 'body'], ['paragraph', 'body'], ['rich-text', 'body'], ['figure', 'media'],
  ['image', 'media'], ['embed', 'media'], ['interactive-embed', 'media'], ['link', 'action'], ['button', 'action'],
]);

const descriptor = (value, key) => value && typeof value === 'object' && Object.getOwnPropertyDescriptor(value, key);
const data = (entry) => entry && Object.hasOwn(entry, 'value');
const own = (value, key) => {
  const entry = descriptor(value, key);
  return data(entry) ? entry.value : undefined;
};

/** @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

/** @param {unknown} value @param {string} path @param {Set<unknown>} [ancestors] @returns {any} */
function snapshot(value, path, ancestors = new Set()) {
  if (value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value)) return value;
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value)) || ancestors.has(value))
    invalid(path, 'Expected acyclic plain data');
  const keys = Reflect.ownKeys(/** @type {object} */ (value));
  const length = list ? own(value, 'length') : 0;
  if (list && keys.length !== length + 1) invalid(path, 'Expected a dense array');
  ancestors.add(value);
  const names = list ? Array.from({ length }, (_, index) => String(index)) : keys;
  const entries = names.map((key) => {
    if (typeof key !== 'string') invalid(path, 'Expected string keys');
    const at = list ? `${path}[${key}]` : `${path}.${key}`;
    const entry = descriptor(value, key);
    if (!data(entry) || !entry.enumerable) invalid(at, 'Expected an enumerable own data property');
    return [key, snapshot(entry.value, at, ancestors)];
  });
  ancestors.delete(value);
  return freeze(list ? entries.map(([, item]) => item) : Object.fromEntries(entries));
}

function record(value, path) {
  if (!isDataRecord(value)) invalid(path, 'Expected a plain record');
  return value;
}

function blockSlot(type, mode) {
  const role = roleAliases.get(type) ?? type;
  if (mode === 'media' || role === 'media') return 'media';
  if (mode === 'link' || role === 'action') return 'action';
  if (role === 'hero' || role === 'heading') return 'title';
  return role === 'badge' ? 'badge' : 'body';
}

function authoredValue(value, slot) {
  if (!isDataRecord(value)) return value;
  if (slot === 'action') return own(value, 'href') ?? own(value, 'value');
  const text = own(value, 'value') ?? own(value, 'text') ?? own(value, 'content');
  if (text !== undefined) return text;
  const keys = Object.keys(value).filter((key) => key !== 'binding');
  return keys.length ? freeze(Object.fromEntries(keys.map((key) => [key, own(value, key)]))) : undefined;
}

function resolve(binding, slot, local, values, path, type = '') {
  record(binding, path);
  const field = own(binding, 'field');
  const mode = own(binding, 'mode');
  const fallback = own(binding, 'fallback');
  const allowed = own(own(BLOCK_CONTRACTS, type), 'bindingModes');
  if (!fieldPath(field)) invalid(path, 'Expected a safe field path');
  if (mode !== undefined && (!modes.includes(mode) || (allowed?.length && !allowed.includes(mode))))
    invalid(path, 'Binding mode does not fit');
  if (fallback !== undefined && typeof fallback !== 'string') invalid(path, 'Expected a text fallback');
  // The model resolver receives only validated binding metadata and the detached plain values map.
  const attachment = { field, mode, fallback };
  const resolved = resolveBlockValue({ __proto__: null, id: field, type: 'slot', binding: attachment }, values);
  return freeze({ ...binding, slot, value: resolved ?? local ?? null });
}

function collectBindings(block, values, path, bindings, prefix = '') {
  const type = own(block, 'type');
  const slots = own(block, 'slots');
  if (slots !== undefined) record(slots, `${path}.slots`);
  const binding = own(block, 'binding');
  const target = binding === undefined ? undefined : blockSlot(type, own(binding, 'mode'));
  for (const name of new Set([...slotNames, ...Object.keys(slots ?? {})])) {
    const source = slots && Object.hasOwn(slots, name) ? own(slots, name) : own(block, name);
    const inline = own(source, 'binding');
    const at = `${path}.slots.${name}`;
    const slot = `${prefix}${name}`;
    if (name === target) {
      if (inline !== undefined) invalid(at, 'Slot has two bindings');
      const legacy = { __proto__: null, id: '', type: name === 'title' ? 'heading' : type,
        binding: { mode: name === 'action' ? 'link'
        : name === 'media' ? 'media' : own(binding, 'mode'), field: undefined, fallback: undefined },
        heading: own(block, 'heading'), text: own(block, 'text'),
        content: own(block, 'content') ?? (name === 'media' ? own(block, 'child') : undefined),
        href: own(block, 'href'), src: own(block, 'src'), caption: own(block, 'caption') };
      const local = authoredValue(source, name) ?? resolveBlockValue(legacy, values);
      bindings.push(resolve(binding, slot, local, values, `${path}.binding`, type));
    } else if (inline !== undefined) {
      bindings.push(resolve(inline, slot, authoredValue(source, name), values, `${at}.binding`));
    }
    if (name === 'items' && Array.isArray(source)) source.forEach((item, index) => {
      if (isDataRecord(item)) collectBindings(item, values, `${at}[${index}]`, bindings, `${slot}[${index}].`);
    });
  }
}

function indexedBlocks(doc, values) {
  const ids = new Set();
  const blocks = [];
  function identify(block, path) {
    record(block, path);
    const id = own(block, 'id');
    if (!named(id) || ids.has(id)) invalid(path, 'Expected a unique block ID');
    ids.add(id);
    return id;
  }
  function visit(list, path, sections = false) {
    if (!Array.isArray(list)) invalid(path, 'Expected a reading-order array');
    list.forEach((block, index) => {
      const at = `${path}[${index}]`;
      const id = identify(block, at);
      const type = own(block, 'type');
      if (sections ? type !== undefined && type !== 'section' : !named(type)) invalid(at, 'Invalid block type');
      if (!sections) {
        const bindings = [];
        collectBindings(block, values, at, bindings);
        const role = own(own(block, 'intent'), 'role') ?? own(block, 'role') ?? roleAliases.get(type) ?? type;
        blocks.push(freeze({ id, type, role, block, bindings: freeze(bindings) }));
      }
      if (sections || type === 'section' || Object.hasOwn(block, 'blocks')) visit(own(block, 'blocks'), `${at}.blocks`);
    });
  }
  const sections = Object.hasOwn(doc, 'sections');
  if (sections && Object.hasOwn(doc, 'blocks')) invalid('doc', 'Provide one block or section list');
  if (own(doc, 'type') === 'section') identify(doc, 'doc');
  const key = sections ? 'sections' : 'blocks';
  visit(own(doc, key), `doc.${key}`, sections);
  if (!blocks.length) invalid('doc', 'Expected at least one block');
  return blocks;
}

const ascii = (value) => value.replace(/[^ -~]/gu, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);

/** @returns {string} */
function cellText(cell) {
  if (cell === null || cell === undefined) return '';
  if (typeof cell !== 'object') return ascii(String(cell)).replaceAll('|', '\\|');
  if (Array.isArray(cell)) return cell.map(cellText).join(' ');
  const text = own(cell, 'text') ?? own(cell, 'content') ?? own(cell, 'value');
  return text === undefined ? '[Structured cell]' : cellText(text);
}

function tableLines(block, bound) {
  const content = own(block, 'content');
  const rows = own(bound, 'rows') ?? (Array.isArray(bound) ? bound : undefined)
    ?? own(block, 'rows') ?? own(content, 'rows') ?? content;
  if (!Array.isArray(rows) || !rows.length) return freeze(['[Table]']);
  const headers = own(bound, 'headers') ?? own(block, 'headers') ?? own(content, 'headers');
  return freeze((Array.isArray(headers) && headers.length ? [headers, ...rows] : rows).map((row) => {
    const cells = own(row, 'cells') ?? row;
    return `| ${(Array.isArray(cells) ? cells : [cells]).map(cellText).join(' | ')} |`;
  }));
}

function embedFallback(block, bound) {
  const content = own(block, 'content');
  const destination = (value) => own(value, 'href') ?? own(value, 'src') ?? value;
  const href = [destination(bound), own(block, 'href'), own(block, 'src'), destination(content)]
    .find((value) => acceptsFieldValue('url', value));
  const title = [own(block, 'label'), own(block, 'title'), own(block, 'caption'), own(block, 'alt'),
    own(content, 'title'), own(content, 'alt')].find(named) ?? 'Embedded content';
  return freeze(href ? { kind: 'link', title, href } : { kind: 'card', title });
}

function projectSurface(blocks, readingOrder, surface) {
  const adaptations = [];
  const projected = blocks.map((entry) => {
    const { id, type, role, block, bindings } = entry;
    let presentation;
    if (surface !== 'web' && (type === 'embed' || type === 'interactive-embed')) {
      const bound = bindings.find(({ slot }) => slot === 'media' || slot === 'action');
      presentation = embedFallback(block, bound?.value);
      adaptations.push(freeze({ blockId: id, from: type, to: presentation.kind,
        reason: 'This surface cannot run the interactive embed.' }));
    } else if (surface === 'tui' && (type === 'table' || type === 'layout-table')) {
      const bound = bindings.find(({ slot }) => slot === 'body');
      presentation = freeze({ kind: 'ascii-summary', lines: tableLines(block, bound?.value) });
      adaptations.push(freeze({ blockId: id, from: type, to: presentation.kind,
        reason: 'Table cells are shown in reading order as text.' }));
    }
    const semantics = getBlockRoleMapping(role, surface);
    return freeze({ ...entry, semantics: semantics ?? null, presentation: presentation ?? freeze({ kind: type }) });
  });
  return { surface, layoutMode: TIER1_SURFACES[surface].layoutMode, readingOrder,
    blocks: freeze(projected), adaptations: freeze(adaptations) };
}

/**
 * Project a block or section document and its nested field values. Authored block data stays under `block`.
 * `bindings` names each attachment's slot and resolved value, with null for an unfilled slot.
 * Stage 2 starts from the Stage 1 checkpoint. Both stages share immutable content and reading order.
 * @param {unknown} input @param {unknown} [values] @param {unknown} [surfaces] IDs or a single ID
 */
export function projectTier1Surfaces(input, values = {}, surfaces = TIER1_SURFACE_IDS) {
  const requested = typeof surfaces === 'string' ? [surfaces] : snapshot(surfaces, 'surfaces');
  if (!Array.isArray(requested) || !requested.length) invalid('surfaces', 'Request at least one Tier-1 surface');
  const ids = new Set(requested.map(normalizeSurfaceId));
  const doc = record(snapshot(input, 'doc'), 'doc');
  const blocks = indexedBlocks(doc, record(snapshot(values, 'values'), 'values'));
  const readingOrder = freeze(blocks.map(({ id }) => id));
  const projections = TIER1_SURFACE_IDS.filter((id) => ids.has(id))
    .map((id) => projectSurface(blocks, readingOrder, id));
  const stage = (number) => freeze(Object.fromEntries(projections.map((entry) => [entry.surface,
    freeze({ ...entry, stage: number })])));
  return freeze({ doc, stage1: stage(1), stage2: stage(2) });
}
