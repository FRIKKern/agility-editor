// Maps one block's slots for a surface. The block, the doc and the options are read once per call as own data
// (slot-map-read.js): the block and the doc are copied under the JSON data contract before any slot is mapped, the
// options are read key by key without destructuring, and every later read of a copy asks for an own key. A read past
// MAX_STEPS or a copy past MAX_DEPTH is refused as read-steps or read-depth. Every built-in is taken at load.
import { fieldPath, resolveBlockValue } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { MAIL_STACK_WIDTH_PX } from './mail-compat.js';
import { apply, charge, copy, hasOwn, isArray, keysOf, option, own, push, put, reader, refuse, sortText, within }
  from './slot-map-read.js';
import { holds, linesFor, pick, positive, record, textOf, visible } from './slot-map-text.js';
import { ASSETS, LINKS, MEDIA, MEDIA_KEYS, actionFor, mediaFor } from './slot-map-media.js';

/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {import('./slot-map-read.js').Reads} Reads */
/** @typedef {import('./slot-map-media.js').Context} Context */
/** @typedef {{ kind: string, text?: string, lines?: string[], captionLines?: string[], items?: Mapped[],
 *   type?: unknown, alt?: string, caption?: string, src?: unknown, href?: unknown, label?: unknown,
 *   width?: unknown, height?: unknown, poster?: unknown, sources?: { src: string, width: number }[],
 *   controls?: boolean, maxWidthPx?: number, cols?: number, rows?: number, fallback?: Slot,
 *   binding?: Record<string, unknown> }} Slot */
/** @typedef {{ id: unknown, type: unknown, slots: Record<string, Slot>, fieldRefs: string[] }} Mapped */

/** @type {Record<string, readonly string[]>} */
const MODES = /** @type {never} */ ({ __proto__: null, title: ['text'], body: ['text', 'rich', 'value'],
  media: ['media'], caption: ['text'], action: ['link'], badge: ['text', 'value'], items: [] });
const SLOTS = ['title', 'body', 'media', 'caption', 'action', 'badge', 'items'];
const ORDER = ['caption', 'title', 'body', 'media', 'action', 'badge', 'items'];

/** @param {unknown} has @param {string} key */
const owns = (has, key) => apply(hasOwn, undefined, [has, key]);

/** The slots a block's legacy fields stand for. @param {Record<string, unknown>} block @param {string} path */
function legacy(block, path) {
  const type = own(block, 'type'), text = own(block, 'text'), content = own(block, 'content');
  const heading = own(block, 'heading'), label = own(block, 'label'), child = own(block, 'child');
  const href = own(block, 'href') === undefined ? content : own(block, 'href');
  if (type === 'heading') return { title: heading ?? text ?? content };
  if (holds(LINKS, type)) return href !== undefined || label != null || text != null
    ? { action: { href, label: label ?? text } } : {};
  if (holds(MEDIA, type)) {
    const raw = child ?? content ?? {};
    const media = { ...pick(block, ASSETS), ...(typeof raw === 'string' ? { src: raw } : record(raw, path)) };
    return apply(keysOf, undefined, [media]).length ? { media: { type, ...media } } : {};
  }
  return { title: heading, [type === 'badge' ? 'badge' : 'body']: content ?? text };
}

/** The bound value of a slot, or its fallback. @param {unknown} binding @param {string} slot @param {string} path
 * @param {unknown} doc */
function resolve(binding, slot, path, doc) {
  const data = record(binding, path, ['field', 'mode', 'fallback']);
  const field = own(data, 'field'), mode = own(data, 'mode'), fallback = own(data, 'fallback');
  if (!fieldPath(field)) refuse('binding-path', path, 'Invalid field path');
  if (!MODES[slot].length || (mode !== undefined && !holds(MODES[slot], mode)))
    refuse('binding-type', path, 'Incompatible mode');
  if (fallback !== undefined && typeof fallback !== 'string') refuse('binding-fallback', path, 'Expected text');
  const ref = /** @type {string} */ (field);
  const live = resolveBlockValue({ id: ref, type: 'slot', binding: { field: ref } },
    /** @type {never} */ (doc));
  if (live !== undefined && (mode === 'text' || mode === 'link') && typeof live !== 'string')
    refuse('binding-value', path, 'Expected string');
  return live ?? fallback;
}

/** @param {Reads} reads @param {unknown} value @param {string} path @param {Context} context @param {number} depth
 * @returns {Mapped} */
function project(reads, value, path, context, depth) {
  charge(reads, 1, depth);
  const block = record(value, path);
  const type = own(block, 'type'), root = own(block, 'binding'), given = own(block, 'slots');
  const authored = given === undefined ? {} : record(given, `${path}.slots`, SLOTS);
  const values = { ...legacy(block, path), ...pick(block, SLOTS), ...authored };
  const rootMode = own(root, 'mode');
  const target = holds(MEDIA, type) || rootMode === 'media' ? 'media'
    : holds(LINKS, type) || rootMode === 'link' ? 'action'
      : type === 'heading' || type === 'hero' ? 'title' : type === 'badge' ? 'badge' : 'body';
  /** @type {unknown[]} */ const refs = [];
  const lists = [own(block, 'boundFieldRefs') ?? [], own(own(block, 'intent'), 'boundFieldRefs') ?? []];
  for (let l = 0; l < lists.length; l += 1) {
    const list = lists[l];
    if (!apply(isArray, undefined, [list])) push(refs, list);
    else {
      const items = /** @type {unknown[]} */ (list);
      for (let i = 0; i < items.length; i += 1) push(refs, items[i]);
    }
  }
  for (let i = 0; i < refs.length; i += 1) if (!fieldPath(refs[i])) refuse('binding-path', path, 'Invalid field refs');
  /** @type {Record<string, true>} */ const seen = { __proto__: null };
  /** @type {string[]} */ const fieldRefs = [];
  const add = (/** @type {unknown} */ field) => {
    const name = /** @type {string} */ (field);
    if (owns(seen, name)) return;
    put(seen, name, true);
    push(fieldRefs, name);
  };
  for (let i = 0; i < refs.length; i += 1) add(refs[i]);
  /** @type {Record<string, unknown>} */ const slots = { __proto__: null };
  for (let n = 0; n < ORDER.length; n += 1) {
    const name = ORDER[n], at = `${path}.slots.${name}`;
    if (owns(authored, name) && owns(block, name)) refuse('slot-conflict', at, 'Duplicate slot');
    const source = own(values, name), sourced = isDataRecord(source);
    const inline = sourced ? own(source, 'binding') : undefined;
    /** @type {Record<string, unknown>} */ const data = {};
    if (sourced) {
      const names = apply(keysOf, undefined, [source]);
      for (let i = 0; i < names.length; i += 1) {
        if (names[i] !== 'binding') put(data, names[i], /** @type {Record<string, unknown>} */ (source)[names[i]]);
      }
    }
    const outer = name === target ? root : undefined;
    if (inline !== undefined && outer !== undefined) refuse('slot-conflict', at, 'Duplicate attachment');
    const binding = inline === undefined ? outer : inline;
    if (source === undefined && binding === undefined) continue;
    const live = binding === undefined ? undefined : resolve(binding, name, `${at}.binding`, context.doc);
    if (binding !== undefined) add(own(binding, 'field'));
    const filled = apply(keysOf, undefined, [data]).length > 0;
    let value = live ?? (inline === undefined ? source : filled ? data : undefined);
    if (live !== undefined) {
      if (name === 'media') value = { ...pick(record(data, at, MEDIA_KEYS), ['type', 'alt', 'caption']),
        ...(typeof live === 'string' ? { src: live } : record(live, at)) };
      else if (name === 'action') value = { ...data, href: live };
      else if (filled) textOf(reads, data, at);
    }
    if (value === undefined) refuse('binding-value', at, 'Missing fallback');
    let entry;
    if (name === 'media') entry = mediaFor(reads, value, at, context, own(own(slots, 'caption'), 'text'));
    else if (name === 'action') entry = actionFor(reads, value, at, context);
    else if (name === 'items') {
      if (!apply(isArray, undefined, [value])) refuse('slot-shape', at, 'Expected list');
      const list = /** @type {unknown[]} */ (value);
      /** @type {Mapped[]} */ const items = [];
      for (let i = 0; i < list.length; i += 1) push(items, project(reads, list[i], `${at}[${i}]`, context, depth + 1));
      for (let i = 0; i < items.length; i += 1) for (let j = 0; j < items[i].fieldRefs.length; j += 1) {
        add(items[i].fieldRefs[j]);
      }
      entry = { kind: 'list', items };
    } else {
      const text = textOf(reads, value, at), kind = name === 'title' ? 'heading' : name === 'body' ? 'text' : name;
      entry = context.surface === 'tui' ? { kind, text, lines: linesFor(text, context.cols) } : { kind, text };
    }
    put(slots, name, binding === undefined ? entry : { ...entry, binding });
  }
  if (!apply(keysOf, undefined, [slots]).length) refuse('slot-empty', path, 'No slots');
  return { id: own(block, 'id'), type, slots: /** @type {Record<string, Slot>} */ (pick(slots, SLOTS)),
    fieldRefs: sortText(reads, fieldRefs) };
}

/** Resolve live values, then binding fallbacks, then authored slot content.
 * @param {unknown} block @param {Surface} surface
 * @param {{ doc?: Record<string, unknown>, cols?: number, rows?: number, halfBlocks?: boolean }} [options]
 * @returns {Mapped & { surface: Surface, cell?: { maxWidthPx: number } }}
 */
export function mapBlockSlots(block, surface, options) {
  const reads = reader();
  return within(reads, () => {
    const doc = option(reads, options, 'doc'), cols = option(reads, options, 'cols');
    const rows = option(reads, options, 'rows'), halfBlocks = option(reads, options, 'halfBlocks');
    // Fresh per call, as destructuring made them; a default applies only to a missing or undefined key.
    /** @type {Context} */ const context = { __proto__: null, surface, doc: undefined,
      cols: /** @type {number} */ (cols === undefined ? 80 : cols),
      rows: /** @type {number} */ (rows === undefined ? 24 : rows),
      halfBlocks: /** @type {boolean} */ (halfBlocks === undefined ? true : halfBlocks) };
    charge(reads);
    if (surface !== 'web' && surface !== 'mail' && surface !== 'tui') {
      refuse('slot-surface', 'surface', 'Unknown surface');
    }
    const { cols: across, rows: down } = context;
    if (surface === 'tui' && (!positive(across) || !positive(down) || typeof context.halfBlocks !== 'boolean'))
      refuse('slot-budget', 'options', 'Invalid budget');
    const source = record(copy(reads, block, 'block'), 'block');
    if (!visible(own(source, 'id')) || !visible(own(source, 'type'))) refuse('slot-block', 'block', 'Invalid block');
    context.doc = copy(reads, doc === undefined ? {} : doc, 'doc');
    const result = project(reads, source, 'block', context, 0);
    return surface === 'mail' ? { surface, ...result, cell: { maxWidthPx: MAIL_STACK_WIDTH_PX } }
      : { surface, ...result };
  });
}
