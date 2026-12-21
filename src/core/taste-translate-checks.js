// The checks taste-translate.js runs over snapshots its reader made: bindings, copy, layout, headings and order. Every
// built-in is taken at load (taste-translate-text.js), lists and tables are written by index, and each step of a walk,
// each comparison of a sort included, is charged to the call's budget through `tick`, so a shared object met on many
// paths costs what walking it again would.
import { bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { at, cut, has, isFinite, isInteger, isList, isRec, matches, names, prop, push, sort, table, tGet, text,
  tSet } from './taste-translate-text.js';

/** @typedef {(code: string, path: string, message: string, blockId?: string) => void} Report */
/** @typedef {{ __proto__?: null, report: Report, tick: () => void }} Context */

const MODES = ['text', 'rich', 'media', 'link', 'value'];
const PRIORITIES = { __proto__: null, primary: 2, secondary: 1, tertiary: 0 };
const SLOTS = ['title', 'subtitle', 'body', 'description', 'label', 'caption', 'alt', 'attribution',
  'summary', 'slots', 'items', 'child', 'children', 'rows', 'cells'];
const LAYOUT = ['layout', 'presentation', 'variant', 'level'];
const VISIBLE = /[^\s\p{Cf}\p{Cc}]/u;

/** @param {unknown} value */
export const rank = (value) => isFinite(value) ? value
  : typeof value === 'string' && has(PRIORITIES, value) ? PRIORITIES[value] : undefined;
export const blockType = (block) => block.type ?? block.kind;
export const heading = (block) => block.role === 'heading' || blockType(block) === 'heading';
export const primaryCopy = (block) => block.heading ?? block.text ?? block.content;

/** @param {readonly unknown[]} list @param {unknown} value */
function includes(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

const TEXT = ['text', 'string'];
function compatibleType(expected, actual) {
  return expected === undefined || expected === actual || (includes(TEXT, expected) && includes(TEXT, actual));
}

function compatibleRef(ref, next) {
  return ref.mode === next.mode && compatibleType(ref.type, next.type) &&
    (ref.fallback === undefined || ref.fallback === next.fallback);
}

/** The node's bindings by field, each checked against the schema table. @param {Context} ctx */
export function readRefs(node, schema, path, ctx) {
  const list = node.boundFieldRefs === undefined ? [] : node.boundFieldRefs;
  if (!isList(list)) ctx.report('invalid-binding', path, 'Expected a list of field refs.');
  const entries = [];
  if (node.binding !== undefined) push(entries, node.binding);
  if (isList(list)) for (let i = 0; i < list.length; i++) push(entries, list[i]);
  const refs = table();
  const type = blockType(node);
  const allowed = typeof type === 'string' && has(BLOCK_CONTRACTS, type) ? BLOCK_CONTRACTS[type].bindingModes : MODES;
  for (let i = 0; i < entries.length; i++) {
    ctx.tick();
    const entry = entries[i];
    const ref = typeof entry === 'string' && !(i === 0 && node.binding !== undefined)
      ? { __proto__: null, field: entry } : entry;
    const field = prop(ref, 'field'), own = prop(ref, 'type');
    const declared = tGet(schema, field);
    const fieldType = own ?? declared;
    const fields = [{ name: field, type: fieldType, title: field }];
    const fits = (mode) => !fieldType ||
      !bindingFinding({ id: field, type, binding: { field, mode } }, { type, fields }, path);
    const authored = prop(ref, 'mode');
    let mode = authored ?? undefined;
    if (mode === undefined && fieldType) {
      for (let j = 0; j < allowed.length && mode === undefined; j++) if (fits(allowed[j])) mode = allowed[j];
    } else if (mode === undefined && allowed.length === 1) mode = allowed[0];
    const prior = tGet(refs, field), fallback = prop(ref, 'fallback');
    const next = { __proto__: null, mode, type: fieldType ?? prior?.type, fallback: fallback ?? prior?.fallback };
    if (!fieldPath(field) || (own !== undefined && !isFieldType(own)) || authored === null ||
        !includes(allowed, mode) || !fits(mode) || !compatibleType(declared, fieldType) ||
        (fallback !== undefined && typeof fallback !== 'string') ||
        (prior && !compatibleRef(prior, next))) {
      ctx.report('invalid-binding', path, 'Incompatible field ref.');
    } else tSet(refs, /** @type {string} */ (field), next);
  }
  return refs;
}

/** @param {Context} ctx */
export function checkRefs(expected, actual, path, ctx, id) {
  for (let i = 0; i < expected.keys.length; i++) {
    ctx.tick();
    const field = expected.keys[i], ref = tGet(expected, field), next = tGet(actual, field);
    if (!next) ctx.report('binding-lost', path, `Missing field ${field}.`, id);
    else if (!compatibleRef(ref, next)) ctx.report('binding-changed', path, `Changed binding for ${field}.`, id);
  }
}

/** Every piece of visible copy in `value`, in reading order. @param {Context} ctx @returns {string[]} */
export function copyOf(value, ctx, includeBlocks = true) {
  ctx.tick();
  /** @type {string[]} */ const out = [];
  if (typeof value === 'string') {
    const copy = text(value);
    if (copy) push(out, copy);
    return out;
  }
  const add = (part) => {
    const copy = copyOf(part, ctx);
    for (let i = 0; i < copy.length; i++) push(out, copy[i]);
  };
  if (isList(value)) {
    // Inline runs can split a word.
    let runs = true, joined = '';
    for (let i = 0; i < value.length && runs; i++) {
      ctx.tick();
      const run = value[i];
      runs = prop(run, 'type') === 'text' && typeof prop(run, 'text') === 'string';
      if (runs) joined += run.text;
    }
    if (runs) return copyOf(joined, ctx);
    for (let i = 0; i < value.length; i++) add(value[i]);
    return out;
  }
  if (!isRec(value)) return out;
  add(primaryCopy(value));
  for (let i = 0; i < SLOTS.length; i++) add(value[SLOTS[i]]);
  add(value.media);
  add(value.action);
  add(includeBlocks && value.blocks);
  return out;
}

/** @param {Context} ctx */
export function checkCopy(source, target, path, ctx) {
  const parts = copyOf(target, ctx, false), remaining = [];
  for (let i = 0; i < parts.length; i++) push(remaining, ` ${parts[i]} `);
  const required = sort(copyOf(source, ctx, false), (a, b) => {
    ctx.tick();
    return b.length - a.length;
  });
  for (let i = 0; i < required.length; i++) {
    const needle = ` ${required[i]} `;
    let index = -1, offset = -1;
    for (let j = 0; j < remaining.length && index < 0; j++) {
      ctx.tick();
      offset = at(remaining[j], needle);
      if (offset >= 0) index = j;
    }
    if (index < 0) ctx.report('text-lost', path, 'Source copy is missing.', source.id);
    else {
      const value = remaining[index];
      remaining[index] = `${cut(value, 0, offset)}  ${cut(value, offset + needle.length)}`;
    }
  }
}

/** Whether two snapshots hold the same layout data. @param {Context} ctx */
export function sameLayout(a, b, ctx) {
  ctx.tick();
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || isList(a) !== isList(b)) return false;
  const keys = names(a);
  if (keys.length !== names(b).length) return false;
  for (let i = 0; i < keys.length; i++) {
    if (!has(b, keys[i]) || !sameLayout(a[keys[i]], b[keys[i]], ctx)) return false;
  }
  return true;
}

/** Whether a block's layout data changed. @param {Context} ctx */
export function layoutChanged(block, next, ctx) {
  for (let i = 0; i < LAYOUT.length; i++) if (!sameLayout(block[LAYOUT[i]], next[LAYOUT[i]], ctx)) return true;
  return false;
}

/** @param {{ block: object, path: string }} entry @param {number} previous @param {Context} ctx */
export function checkHeading({ block, path }, previous, ctx) {
  if (!heading(block)) return previous;
  const { level, id } = block;
  const copy = copyOf(primaryCopy(block), ctx);
  let joined = '';
  for (let i = 0; i < copy.length; i++) joined += i ? ` ${copy[i]}` : copy[i];
  if (!matches(VISIBLE, joined)) ctx.report('empty-heading', path, 'Expected visible heading text.', id);
  if (!isInteger(level) || level < 1 || level > 6) {
    ctx.report('invalid-heading-level', path, 'Expected a level from 1 to 6.', id);
    return previous;
  }
  if (level > previous + 1) ctx.report('skipped-heading-level', path, 'Heading skips a level.', id);
  return level;
}

/** Author priority, reading order and keepTogether groups, over the indexed source and target.
 * @param {{ keys: string[], values: object }} source @param {{ keys: string[], values: object }} target
 * @param {Context} ctx */
export function checkOrder(source, target, ctx) {
  const groups = table(), order = [];
  for (let i = 0; i < source.keys.length; i++) push(order, tGet(source, source.keys[i]));
  let previous;
  for (let i = 0; i < order.length; i++) {
    ctx.tick();
    const entry = order[i];
    const { block, index, end, parent, path } = entry;
    const next = tGet(target, block.id);
    const priority = rank(block.priority);
    if (next && priority !== undefined && rank(next.block.priority) !== priority)
      ctx.report('priority-order', next.path, 'Author priority changed.', block.id);
    if (next && previous?.index > next.index) {
      const code = previous.priority > (priority ?? -Infinity) ? 'priority-order' : 'reading-order';
      ctx.report(code, next.path, 'Changed reading order.', block.id);
    }
    if (next) previous = { __proto__: null, index: next.index, priority };

    const keep = block.keepTogether;
    const key = text(keep) ? `keep:${keep}` : text(block.readingGroup) ? `group:${block.readingGroup}` : undefined;
    if (key) {
      const group = tGet(groups, key) ?? { __proto__: null, ids: [], keep: false, path };
      push(group.ids, block.id);
      group.keep ||= !!keep;
      tSet(groups, key, group);
    } else if (keep === true) {
      const after = end < order.length ? order[end].parent : undefined;
      const last = end > index + 1 || after !== parent ? end : end + 1;
      const ids = [];
      for (let j = index; j < last && j < order.length; j++) push(ids, order[j].block.id);
      tSet(groups, `entry:${i}`, { __proto__: null, ids, keep, path });
    }
  }
  for (let g = 0; g < groups.keys.length; g++) {
    const { ids, keep, path } = tGet(groups, groups.keys[g]);
    const start = tGet(target, ids[0])?.index;
    let together = true;
    for (let i = 0; i < ids.length && together; i++) {
      ctx.tick();
      together = tGet(target, ids[i])?.index === start + i;
    }
    if (keep && !together) ctx.report('keep-together', path, 'Broken keepTogether group.', ids[0]);
  }
}
