// Seam 2 turn-into contracts for page blocks. A contract declares destination paths and binding modes. Every type in
// the M5 catalog (type-contracts.js) can be planned; BLOCK_CONTRACTS is the turn-into palette that the editor offers.
// A plan reads the block, its binding and the map as own data once per call (contract-reads.js), with every built-in
// taken at load, and writes its results with prototype-free descriptors.

import { blockLedger, LEDGER_VERSION, SIGNOFF } from './loss-ledger.js';
import { TYPE_CONTRACTS } from './type-contracts.js';
import {
  copy, DEPTH, isObject, pathParts, put, read, reader, TurnIntoPlanError, unreadable,
} from './contract-reads.js';

export { TurnIntoPlanError };

/** @typedef {import('./types.js').Block} Block */
/** @typedef {Record<string, unknown>} Fields */
/** @typedef {import('./contract-reads.js').Reader} Reader */

const apply = Reflect.apply, hasOwn = Object.hasOwn, freeze = Object.freeze, define = Object.defineProperty;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const sort = Array.prototype.sort, includes = Array.prototype.includes, values = Array.prototype[Symbol.iterator];
const NO_TYPE = 'the source block type has no conversion contract';
const BAD_MAP = 'map must be an object of source and destination paths';

const PALETTE = ['heading', 'paragraph', 'figure', 'image', 'action', 'quote', 'callout', 'cards'];

/** @type {Readonly<Record<string, Readonly<{ fields: readonly string[], bindingModes: readonly string[] }>>>} */
export const BLOCK_CONTRACTS = Object.freeze(Object.fromEntries(PALETTE.map((type) => {
  const { fields, bindingModes } = TYPE_CONTRACTS[type];
  return [type, Object.freeze({ fields, bindingModes })];
})));

/** The palette contract for a block type, or undefined. @param {unknown} type */
export const paletteContract = (type) => typeof type === 'string' && hasOwn(BLOCK_CONTRACTS, type)
  ? BLOCK_CONTRACTS[type] : undefined;

/** The catalog contract for a type, or null. TYPE_CONTRACTS is frozen data. @param {unknown} type */
const contractOf = (type) => typeof type === 'string' && hasOwn(TYPE_CONTRACTS, type) ? TYPE_CONTRACTS[type] : null;

/** @param {Fields} fields @param {string[]} parts @param {unknown} value */
function write(fields, parts, value) {
  let parent = fields;
  for (let at = 0; at < parts.length - 1; at += 1) {
    if (!hasOwn(parent, parts[at])) put(parent, parts[at], {});
    parent = /** @type {Fields} */ (parent[parts[at]]);
  }
  put(parent, parts[parts.length - 1], value);
}

/** @param {readonly string[]} list @param {unknown} item */
const has = (list, item) => apply(includes, list, [item]);

/** @param {unknown} binding @param {readonly string[]} source @param {readonly string[]} target
 * @param {Reader} reads */
function carriesBinding(binding, source, target, reads) {
  if (!reads.isRecord(binding)) return false;
  const value = (/** @type {string} */ key) => reads.own(binding, key).value;
  if (!pathParts(value('field'), reads)) return false;
  const fallback = value('fallback'), mode = value('mode');
  if (fallback !== undefined && typeof fallback !== 'string') return false;
  if (mode === undefined) {
    for (let at = 0; at < source.length; at += 1) if (!has(target, source[at])) return false;
    return source.length > 0;
  }
  return typeof mode === 'string' && has(source, mode) && has(target, mode);
}

/** @typedef {{ end: boolean, next: Map<string, Kept> | null }} Kept */
/** A node of the tree of kept paths, with no prototype. @returns {Kept} */
const fresh = () => /** @type {Kept} */ (/** @type {unknown} */ ({ __proto__: null, end: false, next: null }));

/** @param {Kept} root @param {string[]} parts */
function keep(root, parts) {
  let node = root;
  for (let at = 0; at < parts.length; at += 1) {
    if (node.next === null) node.next = new SavedMap();
    let child = apply(mapGet, node.next, [parts[at]]);
    if (child === undefined) apply(mapSet, node.next, [parts[at], child = fresh()]);
    node = child;
  }
  node.end = true;
}

/**
 * List each unmapped field or whole unmapped subtree. A dot or backslash in a literal stored key is escaped so it
 * cannot collide with a mapped path; such a key is never a kept path, whose names have neither.
 * @param {object} fields @param {Kept} kept @param {string} prefix @param {string[]} drops @param {Reader} reads
 * @param {number} depth
 */
function walk(fields, kept, prefix, drops, reads, depth) {
  if (depth > DEPTH) throw unreadable();
  const keys = reads.keysOf(fields);
  for (let at = 0; at < keys.length; at += 1) {
    const key = keys[at], slot = reads.own(fields, key);
    if (!slot.enumerable) continue;
    let path = prefix, plain = true;
    reads.spend(prefix.length + key.length);
    for (let i = 0; i < key.length; i += 1) {
      const c = key[i];
      if (c === '\\' || c === '.') plain = false;
      path += c === '\\' || c === '.' ? '\\' + c : c;
    }
    const child = plain && kept.next !== null ? apply(mapGet, kept.next, [key]) : undefined;
    if (child?.end) continue;
    if (child?.next && slot.data && isObject(slot.value)) {
      walk(slot.value, child, path + '.', drops, reads, depth + 1);
    } else put(drops, drops.length, path);
  }
}

/** @param {unknown} block @param {string} targetType @param {unknown} map @param {Reader} reads */
function plan(block, targetType, map, reads) {
  const source = contractOf(reads.own(block, 'type').value);
  if (!source) throw new TurnIntoPlanError('type', NO_TYPE);
  const target = contractOf(targetType);
  if (!target) throw new TurnIntoPlanError('type', 'the target block type has no conversion contract');
  if (!reads.isRecord(map)) throw new TurnIntoPlanError('map', BAD_MAP);

  /** @type {Fields} */ const fields = {};
  const copies = new SavedMap(), written = new SavedMap(), mapped = /** @type {string[][]} */ ([]);
  const kept = fresh();
  keep(kept, ['id']);
  keep(kept, ['type']);
  const keys = reads.keysOf(/** @type {object} */ (map));
  for (let at = 0; at < keys.length; at += 1) {
    const from = keys[at], entry = reads.own(map, from);
    if (!entry.enumerable) continue;
    const to = entry.value, parts = pathParts(from, reads);
    if (!entry.data || !parts || parts[0] === 'id' || parts[0] === 'type' || parts[0] === 'binding'
      || !has(target.fields, to) || apply(mapGet, written, [to])) {
      throw new TurnIntoPlanError('map', 'map needs a safe source and a unique path declared by the target');
    }
    const value = read(block, parts, reads);
    write(fields, /** @type {string[]} */ (pathParts(to, reads)), copy(value, reads, copies, 0));
    keep(kept, parts);
    apply(mapSet, written, [to, true]);
    put(mapped, mapped.length, [from, /** @type {string} */ (to)]);
  }

  const binding = reads.own(block, 'binding');
  const bound = binding.data && carriesBinding(binding.value, source.bindingModes, target.bindingModes, reads);
  if (bound) {
    put(fields, 'binding', copy(binding.value, reads, copies, 0));
    keep(kept, ['binding']);
  }
  /** The block's unmapped paths, unsorted. Their own `sort` is the one taken at load.
   * @param {unknown} from @param {Kept} keep */
  const losses = (from, keep) => {
    /** @type {string[]} */ const found = [];
    walk(/** @type {object} */ (from), keep, '', found, reads, 0);
    return freeze({ __proto__: null, sort: () => /** @type {string[]} */ (apply(sort, found, [])) });
  };
  const planned = { fields, source, target, mapped, bound, drops: losses(block, kept).sort() };
  return planned;
}

/**
 * Copy explicit source-to-destination mappings and carry a compatible binding. Values are copied as data. Both
 * types need a catalog contract.
 * Legacy source fields may be mapped explicitly. The sorted loss ledger names every other stored field.
 * @param {Block} block @param {string} targetType @param {Record<string, string>} [map]
 * @returns {{ fields: Fields, drops: string[] }}
 */
export function planTurnInto(block, targetType, map = {}) {
  const { fields, drops } = plan(block, targetType, map, reader());
  return { fields, drops };
}

/** @param {readonly string[]} list @param {readonly string[]} target @param {boolean} kept */
function pick(list, target, kept) {
  /** @type {string[]} */ const out = [];
  for (let at = 0; at < list.length; at += 1) if (has(target, list[at]) === kept) put(out, out.length, list[at]);
  return freeze(apply(sort, out, []));
}

/** @typedef {import('./type-contracts.js').TypeContract} TypeContract */

/** The declared ledger for two contracts, as loss-ledger.js's lossLedger states it.
 * @param {TypeContract} source @param {TypeContract} target */
function declaredLedger(source, target) {
  const kept = pick(source.fields, target.fields, true), dropped = pick(source.fields, target.fields, false);
  const bindingModes = freeze({ kept: pick(source.bindingModes, target.bindingModes, true),
    dropped: pick(source.bindingModes, target.bindingModes, false) });
  return freeze({
    version: LEDGER_VERSION, from: source.type, to: target.type, kept, dropped, bindingModes,
    roundTrip: freeze({ exact: dropped.length === 0 && bindingModes.dropped.length === 0, restores: kept,
      loses: dropped }),
    signoff: SIGNOFF,
  });
}

/**
 * Plan one block's turn-into for the author to confirm: the exact drops for this block, and its ledger (what the map
 * carries and where, what is dropped, and the two contracts' declared ledger), as loss-ledger.js's blockLedger lays
 * it out, from the entries the plan read. Refuses as planTurnInto does.
 * @param {Block} block @param {string} targetType @param {Record<string, string>} [map]
 */
export function previewTurnInto(block, targetType, map = {}) {
  const { drops, source, target, mapped, bound } = plan(block, targetType, map, reader());
  /** @type {Readonly<{ from: string, to: string }>[]} */ const entries = [];
  /** @type {string[]} */ const kept = [];
  for (let at = 0; at < mapped.length; at += 1) {
    put(entries, at, freeze({ from: mapped[at][0], to: mapped[at][1] }));
    put(kept, at, mapped[at][0]);
  }
  if (bound) put(kept, kept.length, 'binding');
  apply(sort, entries, [(/** @type {{ from: string }} */ a, /** @type {{ from: string }} */ b) => a.from < b.from
    ? -1 : 1]);
  // The drops are laid out by loss-ledger.js's blockLedger, so the preview and the ledger cannot disagree on them.
  // It gets no map and its own iterator on the list, and takes its built-ins at load, so a page that replaces one
  // later neither forges nor breaks it. What it lays out must still be exactly the plan's drops: anything it throws,
  // or any other list, is refused as a plan error.
  /** @type {string[]} */ const listed = [];
  for (let at = 0; at < drops.length; at += 1) put(listed, at, drops[at]);
  define(listed, Symbol.iterator, /** @type {PropertyDescriptor} */ (
    /** @type {unknown} */ ({ __proto__: null, value: values })));
  let same = false;
  try {
    const laid = blockLedger(source.type, target.type, {}, false, listed).dropped;
    same = laid.length === drops.length;
    for (let at = 0; same && at < drops.length; at += 1) same = laid[at] === drops[at];
  } catch {
    same = false;
  }
  if (!same) throw new TurnIntoPlanError('map', 'the ledger must lay out exactly the plan\'s drops');
  const declared = declaredLedger(source, target), dropped = [];
  for (let at = 0; at < drops.length; at += 1) put(dropped, at, drops[at]);
  const ledger = freeze({
    version: LEDGER_VERSION, from: declared.from, to: declared.to, mapped: freeze(entries),
    kept: freeze(apply(sort, kept, [])), dropped: freeze(dropped), declared, signoff: SIGNOFF,
  });
  return { drops, ledger };
}
