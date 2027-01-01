// Find and replace over one section. Each public call reads every argument once, through one reader
// (doc-search-read.js), and works on that copy alone: own data slots, built-ins taken at load, no iterator, spread
// list or array method. Anything the reader cannot take as plain own data is refused with the code 'search-data'.

import { resolveBlockValue } from '../model/binding.js';
import { applyBindingOp } from '../ops/binding.js';
import { put, readAll, refused } from './doc-search-read.js';
import { changes, freshSet, replaceInTree, spansOf, spliceHits, write } from './doc-search-edit.js';
import { add, bound, boundLeaves, fieldOf, has, heroPair, holds, isReadonly, joined, leaves, localKeys,
  matcher, own, PRIMARY, TEXT_TYPES, treeOf, typeError, walk } from './doc-search-walk.js';

/** @typedef {import('../model/binding.js').BindingBlock & { blocks?: SearchBlock[] }} SearchBlock */
/** @typedef {{ blocks: SearchBlock[], id?: string, _rev?: string }} BlockTree */
/** @typedef {import('../model/binding.js').FieldSchema & { readonly?: boolean, readOnly?: boolean }} Field */
/** @typedef {import('../ops/binding.js').BindingState<BlockTree>} BindingState */
/** @typedef {BindingState & { schema: { fields: Field[] }, _rev?: string }} BoundTree */
/** @typedef {BlockTree | BoundTree} SearchDoc */
/** @typedef {{ text: string, caseSensitive?: boolean, wholeWord?: boolean, role?: string, fieldKey?: string }} Query */
/** @typedef {{ blockId: string, fieldKey: string, start: number, end: number, match: string }} Match */
/** @typedef {(string | number)[]} Path */
/** @typedef {{ path: Path, text: string }} Leaf */
/** @typedef {{ op: 'patch-block', id: string, patch: Record<string, unknown> }} Patch */
/** @typedef {{ id: string, fieldKey: string }} FieldTarget */
/** @typedef {import('../ops/binding.js').SetBoundValue & FieldTarget} SetValue */
/** @typedef {import('../ops/binding.js').Inverse & FieldTarget} BindingInverse */
/** @typedef {Patch | SetValue} ReplaceOp */
/** @typedef {{ label: string, text: boolean, ops: ReplaceOp[], ifRev?: string }} Batch */
/** @typedef {{ ok: true, batch: Batch, skippedReadonly: Match[] } |
 *   { ok: false, reason: 'readonly', batch: null, skippedReadonly: Match[] }} Plan */

const GLOBAL = globalThis, apply = GLOBAL.Reflect.apply, construct = GLOBAL.Reflect.construct;
const clone = GLOBAL.structuredClone, objectKeys = GLOBAL.Object.keys;
const SavedMap = GLOBAL.Map, mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
const mapHas = SavedMap.prototype.has;

/** @typedef {Record<string, unknown>} Rec */
/** @typedef {Leaf & { spans: Match[], offset: number }} Hit */
/** @typedef {{ __proto__?: null, block: Rec, hits: Hit[], boundKey: unknown, value: unknown }} Group */

/** @param {unknown} doc @param {unknown} query @param {(steps: number) => void} spend @returns {Group[]} */
function groups(doc, query, spend) {
  /** @type {Group[]} */ const out = [];
  const find = matcher(query);
  if (!find) return out;
  const blocks = walk(treeOf(doc), spend), values = bound(doc) ? own(doc, 'doc') : {};
  for (let b = 0; b < blocks.length; b++) {
    const block = blocks[b].block, id = own(block, 'id');
    if (find.role !== undefined && find.role !== (own(block, 'role') ?? own(block, 'type'))) continue;
    const boundKey = own(own(block, 'binding'), 'field');
    const field = fieldOf(doc, boundKey), type = own(field, 'type');
    const value = boundKey === undefined ? undefined
      : resolveBlockValue(/** @type {SearchBlock} */ (/** @type {unknown} */ (block)), /** @type {Rec} */ (values));
    if (boundKey !== undefined && (find.fieldKey === undefined || find.fieldKey === boundKey)) {
      const found = boundLeaves(value, field, spend), hits = [];
      let offset = 0;
      for (let i = 0; i < found.length; i++) {
        const { path, text } = found[i], spans = find.spans(id, /** @type {string} */ (boundKey), text, offset);
        if (spans.length) add(hits, { __proto__: null, path, text, spans, offset });
        offset += text.length + 1;
      }
      if (hits.length) add(out, { __proto__: null, block, hits, boundKey, value });
    }
    if (find.fieldKey !== undefined) continue;
    const hidden = boundKey === undefined ? [] : !field || has(TEXT_TYPES, type) ? PRIMARY : ['content'];
    const liveAlt = type === 'image' && typeof own(value, 'alt') === 'string';
    const keys = localKeys(block, 'search'), hits = [];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (key === 'blocks' || has(hidden, key) || (liveAlt && key === 'alt')) continue;
      const found = leaves(own(block, key), [key], [], spend);
      for (let i = 0; i < found.length; i++) {
        const { path, text } = found[i], spans = find.spans(id, joined(path), text, 0);
        if (spans.length) add(hits, { __proto__: null, path, text, spans, offset: 0 });
      }
    }
    if (hits.length) add(out, { __proto__: null, block, hits, boundKey: undefined, value: block });
  }
  return out;
}

/**
 * Search literal text in block order, case-insensitive by default. Role defaults to the block type.
 * fieldKey filters by binding path. Spans use UTF-16 [start, end) offsets.
 * Structured field offsets count a line break between leaves.
 * @param {SearchDoc} doc @param {Query | string} query @returns {Match[]}
 */
export function searchBlocks(doc, query) {
  const { values, restore, spend } = readAll([doc, query]);
  return restore(/** @type {Match[]} */ (spansOf(groups(values[0], values[1], spend))));
}

/**
 * Plan one history gesture with one write per shared field.
 * failClosed refuses the batch on any readonly match.
 * @param {SearchDoc} doc @param {Query | string} query @param {string} replacement
 * @param {{ failClosed?: boolean }} [opts] @returns {Plan}
 */
export function planReplaceAll(doc, query, replacement, opts) {
  if (typeof replacement !== 'string') throw typeError('Replacement must be a string');
  const { values, restore, spend } = readAll([doc, query, replacement, opts]);
  const source = values[0], options = values[3], flag = own(options, 'failClosed');
  if (options === null) throw typeError('The options must be a record');
  const failClosed = flag === undefined ? false : flag;
  const matches = groups(source, values[1], spend);
  const readonly = (/** @type {Group} */ group) => isReadonly(fieldOf(source, group.boundKey));
  /** @type {Group[]} */ const locked = [];
  for (let i = 0; i < matches.length; i++) if (readonly(matches[i])) add(locked, matches[i]);
  const skippedReadonly = /** @type {Match[]} */ (spansOf(locked));
  if (failClosed && skippedReadonly.length) {
    return restore({ ok: /** @type {const} */ (false), reason: /** @type {const} */ ('readonly'), batch: null,
      skippedReadonly });
  }

  /** @type {ReplaceOp[]} */ const ops = [];
  const seen = construct(SavedMap, []);
  let seeded = 0;
  for (let g = 0; g < matches.length; g++) {
    const group = matches[g], { block, hits, boundKey, value } = group;
    if (readonly(group) || apply(mapHas, seen, [boundKey])) continue;
    /** @type {Hit[]} */ const changed = [];
    for (let i = 0; i < hits.length; i++) if (changes(hits[i], replacement)) add(changed, hits[i]);
    if (!changed.length) continue;
    let next = value;
    const fresh = freshSet();
    for (let i = 0; i < changed.length; i++) {
      const { path, text, spans, offset } = changed[i];
      next = write(next, path, 0, spliceHits(text, spans, offset, replacement), spend, fresh);
    }
    const id = /** @type {string} */ (own(block, 'id'));
    if (boundKey !== undefined) {
      const fieldKey = /** @type {string} */ (boundKey);
      const op = /** @type {SetValue} */ ({ op: 'set-bound-value', id, fieldKey, value: clone(next) });
      applyBound(source, block, op);
      add(ops, op);
      apply(mapSet, seen, [boundKey, value]);
      seeded++;
    } else {
      /** @type {Path} */ const keys = [];
      for (let i = 0; i < changed.length; i++) if (!has(keys, changed[i].path[0])) add(keys, changed[i].path[0]);
      /** @type {Rec} */ const patch = {};
      for (let i = 0; i < keys.length; i++) put(patch, keys[i], clone(own(next, keys[i])));
      const pair = heroPair(block);
      if (pair?.same && has(keys, pair.head)) put(patch, pair.intro, own(patch, pair.head));
      add(ops, { op: /** @type {const} */ ('patch-block'), id, patch });
    }
  }
  // Seeding a missing field must preserve a common fallback across aliases.
  if (seeded && bound(source)) {
    const blocks = walk(own(source, 'section'), spend), values = /** @type {Rec} */ (own(source, 'doc'));
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i].block, key = own(own(block, 'binding'), 'field');
      if (apply(mapHas, seen, [key]) && apply(mapGet, seen, [key])
        !== resolveBlockValue(/** @type {SearchBlock} */ (/** @type {unknown} */ (block)), values))
        throw refused('binding-value', 'One field has different fallbacks across blocks');
    }
  }
  const ifRev = own(source, '_rev') ?? (bound(source) ? own(own(source, 'doc'), '_rev') : undefined);
  const batch = { label: 'Replace all', text: true, ops, ...(typeof ifRev === 'string' && { ifRev }) };
  return restore({ ok: /** @type {const} */ (true), batch, skippedReadonly });
}

/** @param {unknown} doc @param {Rec} block @param {unknown} op */
function applyBound(doc, block, op) {
  const fieldKey = own(op, 'fieldKey');
  if (!bound(doc) || own(own(block, 'binding'), 'field') !== fieldKey)
    throw refused('binding', 'The replacement needs its original document binding');
  if (isReadonly(fieldOf(doc, fieldKey))) throw refused('readonly', 'The document field is readonly');
  const state = /** @type {BindingState} */ (/** @type {unknown} */ ({ .../** @type {object} */ (doc),
    section: { blocks: [block] } }));
  const result = applyBindingOp(state, /** @type {SetValue | BindingInverse} */ (op));
  return {
    section: { .../** @type {object} */ (doc), doc: own(own(result, 'state'), 'doc') },
    inverse: { .../** @type {object} */ (own(result, 'inverse')), id: own(block, 'id'), fieldKey },
  };
}

/**
 * Adapter for one history transaction. Check the batch revision fence before applying.
 * @template {SearchDoc} D @param {D} doc @param {ReplaceOp | BindingInverse} op
 * @returns {{ section: D, inverse: Patch | BindingInverse }}
 */
export function applyReplaceOp(doc, op) {
  const { values, restore, spend } = readAll([doc, op]);
  const source = values[0], change = values[1];
  if (change === null || change === undefined) throw typeError('A replacement needs an op');
  const blocks = walk(treeOf(source), spend), id = own(change, 'id');
  /** @type {{ block: Rec, path: number[] }[]} */ const targets = [];
  for (let i = 0; i < blocks.length; i++) if (own(blocks[i].block, 'id') === id) add(targets, blocks[i]);
  if (targets.length !== 1) throw refused('block', 'A replacement must name one existing block');
  const { block, path } = targets[0], kind = own(change, 'op');
  if (kind === 'set-bound-value') {
    const { section, inverse } = applyBound(source, block, change);
    return restore({ section: /** @type {D} */ (/** @type {unknown} */ (section)),
      inverse: /** @type {BindingInverse} */ (/** @type {unknown} */ (inverse)) });
  }
  if (kind !== 'patch-block') throw refused('op', 'Expected a replacement op');
  const patch = own(change, 'patch'), keys = objectKeys(patch), slots = localKeys(block, 'patch');
  for (let i = 0; i < keys.length; i++) {
    if (!holds(block, keys[i]) || !has(slots, keys[i]) || keys[i] === 'blocks')
      throw refused('patch', 'A replacement patch must update existing content slots');
  }
  const next = replaceInTree(treeOf(source), path, 0, { ...block, .../** @type {object} */ (clone(patch)) }, spend);
  /** @type {Rec} */ const undo = {};
  for (let i = 0; i < keys.length; i++) put(undo, keys[i], clone(own(block, keys[i])));
  return restore({
    section: /** @type {D} */ (/** @type {unknown} */ (bound(source) ? { .../** @type {object} */ (source),
      section: next } : next)),
    inverse: { op: /** @type {const} */ ('patch-block'), id: /** @type {string} */ (id), patch: undo },
  });
}
