// Seam 2 turn-into contracts for page blocks. A contract declares destination paths and binding modes. Every type in
// the M5 catalog (type-contracts.js) can be planned; BLOCK_CONTRACTS is the turn-into palette that the editor offers.

import { blockLedger } from './loss-ledger.js';
import { getTypeContract, TYPE_CONTRACTS } from './type-contracts.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {Record<string, unknown>} Fields */

const PALETTE = ['heading', 'paragraph', 'figure', 'image', 'action', 'quote', 'callout', 'cards'];

/** @type {Readonly<Record<string, Readonly<{ fields: readonly string[], bindingModes: readonly string[] }>>>} */
export const BLOCK_CONTRACTS = Object.freeze(Object.fromEntries(PALETTE.map((type) => {
  const { fields, bindingModes } = TYPE_CONTRACTS[type];
  return [type, Object.freeze({ fields, bindingModes })];
})));

/** The palette contract for a block type, or undefined. @param {unknown} type */
export const paletteContract = (type) => typeof type === 'string' && Object.hasOwn(BLOCK_CONTRACTS, type)
  ? BLOCK_CONTRACTS[type] : undefined;

const RESERVED = new Set(['id', 'type', 'binding']);
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

export class TurnIntoPlanError extends Error {
  constructor(/** @type {'type' | 'map'} */ code, /** @type {string} */ message) {
    super(message);
    this.name = 'TurnIntoPlanError';
    this.code = code;
  }
}

/** @param {unknown} value @returns {value is Fields} */
function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** @param {unknown} path */
function pathParts(path) {
  if (typeof path !== 'string') return;
  const parts = path.split('.');
  if (parts.every((part) => SEGMENT.test(part) && !UNSAFE.has(part))) return parts;
}

/** @param {Block} block @param {string[]} parts */
function read(block, parts) {
  /** @type {unknown} */ let value = block;
  for (const part of parts) {
    const field = isRecord(value) && Object.getOwnPropertyDescriptor(value, part);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) {
      throw new TurnIntoPlanError('map', 'each mapped source path must name an existing field');
    }
    value = field.value;
  }
  return value;
}

/** @param {Fields} fields @param {string} path @param {unknown} value */
function write(fields, path, value) {
  const parts = path.split('.');
  const leaf = parts.pop();
  let parent = fields;
  for (const key of parts) {
    if (!Object.hasOwn(parent, key)) parent[key] = {};
    parent = /** @type {Fields} */ (parent[key]);
  }
  parent[leaf] = value;
}

/** @param {unknown} binding @param {readonly string[]} source @param {readonly string[]} target */
function carriesBinding(binding, source, target) {
  if (!isRecord(binding) || !pathParts(binding.field)) return false;
  if (binding.fallback !== undefined && typeof binding.fallback !== 'string') return false;
  if (binding.mode === undefined) return source.length > 0 && source.every((mode) => target.includes(mode));
  return typeof binding.mode === 'string' && source.includes(binding.mode) && target.includes(binding.mode);
}

/**
 * List each unmapped field or whole unmapped subtree. A dot or backslash in a literal stored key is escaped so it
 * cannot collide with a mapped path.
 * @param {Fields} fields @param {Set<string>} kept @param {string} [prefix] @returns {string[]}
 */
function losses(fields, kept, prefix = '') {
  const drops = [];
  for (const key of Object.keys(fields)) {
    const path = prefix + key.replaceAll('\\', '\\\\').replaceAll('.', '\\.');
    if (kept.has(path)) continue;
    if ([...kept].some((keep) => keep.startsWith(path + '.'))) {
      drops.push(...losses(/** @type {Fields} */ (fields[key]), kept, path + '.'));
    } else {
      drops.push(path);
    }
  }
  return drops;
}

/**
 * Copy explicit source-to-destination mappings and carry a compatible binding. Values are copied as data. Both
 * types need a catalog contract.
 * Legacy source fields may be mapped explicitly. The sorted loss ledger names every other stored field.
 * @param {Block} block @param {string} targetType @param {Record<string, string>} [map]
 * @returns {{ fields: Fields, drops: string[] }}
 */
export function planTurnInto(block, targetType, map = {}) {
  const source = getTypeContract(block?.type);
  if (!source) throw new TurnIntoPlanError('type', 'the source block type has no conversion contract');
  const target = getTypeContract(targetType);
  if (!target) throw new TurnIntoPlanError('type', 'the target block type has no conversion contract');
  if (!isRecord(map)) throw new TurnIntoPlanError('map', 'map must be an object of source and destination paths');

  /** @type {Fields} */ const fields = {};
  const kept = new Set(['id', 'type']);
  const written = new Set();
  for (const [from, to] of Object.entries(map)) {
    const parts = pathParts(from);
    if (!parts || RESERVED.has(parts[0]) || !target.fields.includes(to) || written.has(to)) {
      throw new TurnIntoPlanError('map', 'map needs a safe source and a unique path declared by the target');
    }
    write(fields, to, read(block, parts));
    kept.add(from);
    written.add(to);
  }

  if (Object.hasOwn(block, 'binding') && carriesBinding(block.binding, source.bindingModes, target.bindingModes)) {
    fields.binding = block.binding;
    kept.add('binding');
  }
  return { fields: structuredClone(fields), drops: losses(block, kept).sort() };
}

/**
 * Plan one block's turn-into for the author to confirm: the exact drops for this block, and its ledger (what the map
 * carries and where, what is dropped, and the two contracts' declared ledger). Refuses as planTurnInto does.
 * @param {Block} block @param {string} targetType @param {Record<string, string>} [map]
 */
export function previewTurnInto(block, targetType, map = {}) {
  const { fields, drops } = planTurnInto(block, targetType, map);
  return { drops, ledger: blockLedger(block.type, targetType, map, Object.hasOwn(fields, 'binding'), drops) };
}
