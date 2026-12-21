// Field suggestions for a block's binding slot, beside page code that may replace an Array, String, RegExp, Set or Map
// member or plant an Object.prototype getter: a call copies the caller's state, block or field once as own data
// (field-suggest-read.js), within a step budget, and every built-in it calls was taken at load.
import { fieldPath } from '../model/binding.js';
import { accepts, live, localCopy } from './field-suggest-model.js';
import { isList, isRecord, owns, push, reader, record, refuse } from './field-suggest-read.js';
import { indexIn, modeOf, SHARED, slotOf } from './field-suggest-slot.js';
import {
  add, detached, has, joined, lastSegment, lookup, matches, newMap, newSet, slug, sorted, store, trimmed, words,
} from './field-suggest-text.js';

const DIGIT_START = /^[0-9]/;

/** @param {string} a @param {string} b */
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @import { BindingBlock as Block, FieldBinding, FieldSchema as Field } from '../model/binding.js' */
/** @import { BindingState } from '../ops/binding.js' */
/** @typedef {NonNullable<FieldBinding['mode']>} Mode */
/** @typedef {Field['type']} FieldType */
/** @typedef {BindingState<{ blocks: Block[], readOnly?: boolean }> & { readOnly?: boolean }} State */
/** @typedef {{ kind: 'field', field: Field, mode: Mode }} Existing */
/** @typedef {{ kind: 'new', label: '+ New field', field: Field, mode: Mode }} NewField */
/** @typedef {{ blockIds: string[], field: Field, mode: 'text', initialValue: string }} Promotion */
/** @typedef {Record<string, unknown>} Rec */
/** @typedef {ReturnType<typeof reader>} Reader */
/** @typedef {{ doc: Rec, blocks: Rec[], fields: Rec[], readOnly: boolean, r: Reader }} View */

/** The picker and the suggestions use the same slot rules. The block, and each field `modeFor` is given, is read
 * once as own data. @param {Block} block */
export function bindingSlot(block) {
  const slot = slotOf(record(reader().copy(block)));
  if (!slot) return;
  return {
    title: slot.title, hints: slot.hints, types: slot.types,
    /** @param {Field} field */
    modeFor: (field) => modeOf(slot, record(reader().copy(field))),
  };
}

/** @param {string} value */
export const fieldSlug = (value) => typeof value === 'string' ? slug(value) : '';

/** @param {string} title @param {string} fallback @param {(name: string) => boolean} holds */
function nameFor(title, fallback, holds) {
  let base = fieldSlug(title);
  if (matches(DIGIT_START, base)) base = `field_${base}`;
  if (!fieldPath(base)) base = fieldSlug(fallback);
  let name = base;
  for (let suffix = 2; holds(name); suffix++) name = `${base}_${suffix}`;
  return name;
}

/** @param {string} title @param {string} fallback @param {Set<string>} taken */
export function availableFieldName(title, fallback, taken) {
  return nameFor(title, fallback, (name) => {
    try {
      return has(taken, name);
    } catch {
      return refuse('taken names must be a Set');
    }
  });
}

/** The caller's state copied once as own data, or a TypeError of ours. @param {unknown} state @returns {View} */
function viewOf(state) {
  const r = reader(), s = r.copy(state);
  if (!isRecord(s)) return refuse('the state must be own data');
  const section = s.section, schema = s.schema, doc = s.doc;
  if (!isRecord(section) || !isList(section.blocks)) return refuse('state.section.blocks must be a list of own data');
  if (!isRecord(schema) || !isList(schema.fields)) return refuse('state.schema.fields must be a list of own data');
  if (!isRecord(doc)) return refuse('state.doc must be own data');
  /** @type {Rec[]} */ const blocks = [], fields = [];
  for (let i = 0; i < section.blocks.length; i++) if (isRecord(section.blocks[i])) push(blocks, section.blocks[i]);
  for (let i = 0; i < schema.fields.length; i++) push(fields, record(schema.fields[i]));
  return { doc, blocks, fields, readOnly: s.readOnly === true || section.readOnly === true, r };
}

/** @param {View} view */
function occupiedNames({ doc, blocks, fields, r }) {
  const names = newSet(), keys = r.keys(doc);
  for (let i = 0; i < keys.length; i++) add(names, keys[i]);
  for (let i = 0; i < fields.length; i++) {
    add(names, fieldPath(fields[i].name)?.[0]);
    add(names, fieldPath(fields[i].key)?.[0]);
  }
  for (let i = 0; i < blocks.length; i++) add(names, fieldPath(record(blocks[i].binding).field)?.[0]);
  return names;
}

/** @param {View} view */
function editableBlocks({ blocks, readOnly, r }) {
  /** @type {Rec[]} */ const out = [];
  if (readOnly) return out;
  const ids = newSet(), duplicates = newSet();
  for (let i = 0; i < blocks.length; i++) {
    if (has(ids, blocks[i].id)) add(duplicates, blocks[i].id);
    add(ids, blocks[i].id);
  }
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i], id = block.id;
    // A binding the copy could not read (a getter, a cut cycle) is still a binding: the block is not free.
    const unbound = owns(block, 'binding') ? block.binding === undefined : !r.named(block, 'binding');
    if (typeof id === 'string' && trimmed(id) && !has(duplicates, id) && unbound && block.readOnly !== true
      && block.locked !== true) push(out, block);
  }
  return out;
}

/** @param {string[]} tokens @param {Set<unknown>} set */
function counted(tokens, set) {
  let n = 0;
  for (let i = 0; i < tokens.length; i++) if (has(set, tokens[i])) n++;
  return n;
}

/** @param {string[]} items */
function setOf(items) {
  const set = newSet();
  for (let i = 0; i < items.length; i++) add(set, items[i]);
  return set;
}

/**
 * Rank compatible fields by exact label, label tokens, local copy tokens, slot hints, type preference and path.
 * The final row proposes an available name and preferred type for a new field. The state is read once as own data.
 * @param {State} state @param {string} blockId @returns {(Existing | NewField)[]}
 */
export function suggestFieldBindings(state, blockId) {
  const view = viewOf(state), editable = editableBlocks(view);
  /** @type {(Existing | NewField)[]} */ const result = [];
  let block;
  for (let i = 0; !block && i < editable.length; i++) if (editable[i].id === blockId) block = editable[i];
  const slot = block && slotOf(block);
  if (!block || !slot) return result;

  let label;
  const named = [block.label, block.title, block.name];
  for (let i = 0; label === undefined && i < 3; i++) {
    const value = named[i];
    if (typeof value === 'string' && trimmed(value)) label = value;
  }
  const labelTokens = words(label), labelWords = setOf(labelTokens), labelKey = joined(labelTokens, ' ');
  const copyWords = setOf(words(indexIn(slot.types, 'text') >= 0 ? localCopy(block) : undefined));
  const seen = newSet();
  /** @type {{ field: Rec, mode: Mode, order: number, exact: number, label: number, copy: number, hint: number }[]} */
  const ranked = [];
  for (let i = 0; i < view.fields.length; i++) {
    const field = view.fields[i];
    if (has(seen, field.name)) continue;
    add(seen, field.name);
    const order = indexIn(slot.types, field.type);
    const mode = order < 0 ? undefined : modeOf(slot, field);
    if (!mode) continue;
    // Only the live value counts here, as resolveBlockValue gave for a block of just id, type and binding.
    const value = live(view.doc, field.name);
    if (value !== undefined && !accepts(field.type, value)) continue;

    const path = words(field.name), leaf = words(lastSegment(field.name)), title = words(field.title);
    /** @type {string[]} */ const tokens = [];
    const both = setOf([]);
    const parts = [path, title];
    for (let k = 0; k < 2; k++) for (let j = 0; j < parts[k].length; j++) {
      if (!has(both, parts[k][j])) push(tokens, parts[k][j]);
      add(both, parts[k][j]);
    }
    const exact = labelKey !== '' && (joined(path, ' ') === labelKey || joined(leaf, ' ') === labelKey
      || joined(title, ' ') === labelKey);
    let hint = 0;
    for (let j = 0; j < slot.hints.length; j++) if (has(both, slot.hints[j])) hint = 1;
    push(ranked, { field, mode, order, exact: exact ? 1 : 0, label: counted(tokens, labelWords),
      copy: counted(tokens, copyWords), hint });
  }
  sorted(ranked, (a, b) => b.exact - a.exact || b.label - a.label || b.copy - a.copy || b.hint - a.hint
    || a.order - b.order || compare(/** @type {string} */ (a.field.name), /** @type {string} */ (b.field.name)));

  for (let i = 0; i < ranked.length; i++) {
    const field = /** @type {Field} */ (/** @type {unknown} */ (detached(ranked[i].field)));
    push(result, { kind: 'field', field, mode: ranked[i].mode });
  }
  const title = typeof label === 'string' ? trimmed(label) : slot.title;
  const taken = occupiedNames(view), name = nameFor(title, slot.title, (n) => has(taken, n));
  for (let i = 0; i < slot.types.length; i++) {
    /** @type {Field} */ const field = { name, title, type: slot.types[i] };
    const mode = modeOf(slot, field);
    if (mode) {
      push(result, { kind: 'new', label: '+ New field', field, mode });
      break;
    }
  }
  return result;
}

/**
 * Propose one shared text field for each exact, nonblank repeat in the section's editable text slots.
 * Keep each original character in the seed. Order by reuse count, then copy, and sort the ids. The state is read
 * once as own data.
 * @param {State} state @returns {Promotion[]}
 */
export function suggestFieldPromotions(state) {
  const view = viewOf(state), editable = editableBlocks(view);
  /** @type {Map<string, number>} */ const index = newMap();
  /** @type {string[]} */ const values = [];
  /** @type {string[][]} */ const groups = [];
  for (let i = 0; i < editable.length; i++) {
    const block = editable[i], slot = slotOf(block);
    if (!slot || modeOf(slot, SHARED) !== 'text') continue;
    const value = localCopy(block);
    if (!trimmed(value)) continue;
    let at = lookup(index, value);
    if (at === undefined) {
      at = values.length;
      store(index, value, at);
      push(values, value);
      push(groups, []);
    }
    push(groups[at], /** @type {string} */ (block.id));
  }
  /** @type {number[]} */ const order = [];
  for (let i = 0; i < groups.length; i++) if (groups[i].length > 1) push(order, i);
  sorted(order, (a, b) => groups[b].length - groups[a].length || compare(values[a], values[b]));
  const taken = occupiedNames(view);
  /** @type {Promotion[]} */ const out = [];
  for (let i = 0; i < order.length; i++) {
    const initialValue = values[order[i]], title = trimmed(initialValue);
    const name = nameFor(title, 'Shared copy', (n) => has(taken, n));
    add(taken, name);
    push(out, { blockIds: sorted(groups[order[i]], compare), field: { name, title, type: 'text' }, mode: 'text',
      initialValue });
  }
  return out;
}
