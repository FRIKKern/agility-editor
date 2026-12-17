// Two-client trace merge (M6). Each client stamps its ops as { clientId, seq, lamport, op } and sends them as a trace.
// The merge depends only on the set of stamped ops. Entries are screened, retries are deduplicated, and the rest are
// sorted by (lamport, clientId, seq). They are then folded over the base one at a time through the caller's `step`,
// which must throw OpRefused for any op that would leave an invalid document. A refused op is reported and never
// stored. When a later op replaces another client's place, pin, variant, site styles or binding, the replaced write
// is kept as a restore op that applies to the merged document (docs/SEAMS.md seam 2 rule 4). Two clients with the
// same base and the same ops get the same document, whatever order the ops arrived in. A trace is made against the
// base and the client's own earlier ops only: a domain's `intent` reads that view, so a positional op keeps its
// target.

import { OpRefused } from '../ops/place.js';

/** @typedef {Record<string, any>} Op */
/** @typedef {{ clientId: string, seq: number, lamport: number, op: Op }} StampedOp */
/** @typedef {{ stamped: StampedOp, code: string, message: string }} Rejection */
/** @typedef {{ key: string, winner: StampedOp, loser: StampedOp, restoreOp: Op | null }} Restore */
/** @template D @typedef {{ doc: D, applied: StampedOp[], rejected: Rejection[], restores: Restore[] }} Merged */
/**
 * @template D @typedef {{
 *   intent?: (view: D, op: Op) => unknown,
 *   rewrite?: (doc: D, op: Op, intent: unknown) => Op | null,
 *   restore?: (op: Op, after: D, final: D) => Op | null, derived?: (doc: D, op: Op) => boolean,
 * }} Domain
 * `intent` reads the client's own view before its op; `rewrite` turns the op into the one to apply now (null: it is
 * already done); `restore` writes the op that brings a replaced write back as it stood after it was applied;
 * `derived` says whether the op's frame is derived in the document.
 */

const BANNED = new Set(['__proto__', 'constructor', 'prototype']);
const STAMP_KEYS = new Set(['clientId', 'seq', 'lamport', 'op']);
const NAME_FIELDS = ['section', 'frame', 'id', 'afterId', 'field'];
const INDEX = /^(0|[1-9]\d*)$/;
export const MAX_ENTRIES = 4096;
const MAX_DEPTH = 64;

/** A usable identifier: a non-empty trimmed string that is not a prototype name. @param {unknown} value */
export const safeName = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value
  && !BANNED.has(value);
const isCount = (/** @type {unknown} */ value) => Number.isSafeInteger(value) && /** @type {number} */ (value) >= 0;

/** The last refusal, told from a trap's throw by identity. */
let refused;
/** @param {string} path @param {string} message @returns {never} */
const refuse = (path, message) => { throw (refused = new OpRefused('trace', `${path} ${message}`)); };

/**
 * Refuses anything but plain data: getters, sparse arrays, symbols, class instances, non-finite numbers, -0,
 * undefined and prototype-named keys. It reads descriptors only, so no getter runs.
 * @param {unknown} value @param {string} path @param {number} depth
 */
function plainData(value, path, depth) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) refuse(path, 'is not a finite number');
    return;
  }
  if (typeof value !== 'object') refuse(path, 'is not plain data');
  if (depth > MAX_DEPTH) refuse(path, 'is nested too deep');
  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null)
    refuse(path, 'is not a plain object or list');
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== 'string') refuse(path, 'has a symbol key');
    if (array && key === 'length') continue;
    if (array ? !INDEX.test(key) : BANNED.has(key)) refuse(path, `has the key ${JSON.stringify(key)}`);
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (!slot || !Object.hasOwn(slot, 'value')) refuse(`${path}.${key}`, 'is a getter, not data');
    plainData(slot.value, `${path}.${key}`, depth + 1);
  }
  if (array && keys.length - 1 !== /** @type {unknown[]} */ (value).length) refuse(path, 'has holes');
}

/** A copy with keys in code-unit order, so equal ops are equal bytes. @param {any} value @returns {any} */
export function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

/** @param {unknown} entry @param {string} path @returns {StampedOp} */
function screen(entry, path) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) refuse(path, 'is not a stamped op');
  const { clientId, seq, lamport, op } = /** @type {any} */ ({ __proto__: null, ...entry });
  if (Object.keys(entry).some((key) => !STAMP_KEYS.has(key))) refuse(path, 'has a key that is not a stamp');
  if (!safeName(clientId)) refuse(`${path}.clientId`, 'is not a client id');
  if (!isCount(seq) || !isCount(lamport)) refuse(path, 'needs whole seq and lamport numbers');
  if (op === null || typeof op !== 'object' || Array.isArray(op)) refuse(`${path}.op`, 'is not an op');
  return { clientId, seq, lamport, op: sortKeys(op) };
}

/** @param {StampedOp} a @param {StampedOp} b */
export function compareStamps(a, b) {
  return (a.lamport - b.lamport) || (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0)
    || (a.seq - b.seq);
}

/** Screens, deduplicates and orders every entry. A (clientId, seq) used for two different entries is refused.
 * @param {unknown} traces @returns {{ entries: StampedOp[], reused: Rejection[] }} */
export function orderTraces(traces) {
  try { plainData(traces, 'traces', 0); } catch (e) { throw e === refused ? e : refuse('traces', 'is not plain data'); }
  /** @type {unknown} */ let copy;
  // A proxy can report data descriptors and still hand out other values; structuredClone refuses proxies.
  try { copy = structuredClone(traces); } catch { refuse('traces', 'is not plain data'); }
  if (!Array.isArray(copy) || !copy.every(Array.isArray)) refuse('traces', 'is not a list of traces');
  const all = /** @type {unknown[][]} */ (copy).flatMap((trace, t) => trace.map((e, k) => screen(e, `${t}.${k}`)));
  if (all.length > MAX_ENTRIES) refuse('traces', `hold more than ${MAX_ENTRIES} ops`);
  /** @type {Map<string, Map<string, StampedOp>>} */ const byStamp = new Map();
  for (const stamped of all) {
    const id = JSON.stringify([stamped.clientId, stamped.seq]);
    const same = byStamp.get(id) ?? new Map();
    same.set(JSON.stringify(stamped), stamped);
    byStamp.set(id, same);
  }
  const bytes = (/** @type {StampedOp} */ s) => JSON.stringify(s);
  const order = (/** @type {StampedOp} */ a, /** @type {StampedOp} */ b) =>
    compareStamps(a, b) || (bytes(a) < bytes(b) ? -1 : bytes(a) > bytes(b) ? 1 : 0);
  const entries = [], reused = [];
  for (const same of byStamp.values()) {
    if (same.size === 1) entries.push(...same.values());
    else reused.push(...same.values());
  }
  return {
    entries: entries.sort(order),
    reused: reused.sort(order).map((stamped) => ({ stamped, code: 'stamp-reused',
      message: `${stamped.clientId} used seq ${stamped.seq} for two different ops` })),
  };
}

/** The value an op writes as a whole, if any: later writes to it replace earlier ones. @param {Op} op */
function target(op) {
  switch (op.op) {
    case 'place': return ['place', op.section, op.frame, op.id];
    case 'pin-frame': return ['pin', op.section, op.frame];
    case 'set-section-variant': return ['variant', op.section];
    case 'set-site-styles': return ['site-styles', op.section];
    case 'bind-field': case 'unbind-field': return ['binding', op.section, op.id];
    default: return null;
  }
}

/** @param {Op} op */
function checkNames(op) {
  const { op: verb, section, block } = /** @type {Op} */ ({ __proto__: null, ...op });
  if (typeof verb !== 'string') throw new OpRefused('op', 'an op names its verb');
  if (!safeName(section)) throw new OpRefused('section', 'a merged op names its section');
  for (const field of NAME_FIELDS) {
    if (Object.hasOwn(op, field) && !safeName(op[field])) throw new OpRefused('id', `${field} is not a usable name`);
  }
  if (block !== undefined && !safeName(block?.id)) throw new OpRefused('id', 'block.id is not a usable name');
}

/** @param {unknown} error */
const refusal = (error) => {
  if (error instanceof OpRefused) return error;
  if (error instanceof TypeError) return new OpRefused('op', error.message);
  throw error;
};

/**
 * Folds the ordered ops over `base`. `step(doc, op)` returns the next document or throws OpRefused. It must not
 * change `doc`. Each restore op is checked against the merged document and left null when it would be refused.
 * @template D @param {D} base @param {unknown} traces @param {(doc: D, op: Op) => D} step
 * @param {Domain<D>} [domain] @returns {Merged<D>}
 */
export function mergeTraces(base, traces, step, domain = {}) {
  const { entries, reused } = orderTraces(traces);
  /** @type {Map<StampedOp, unknown>} */ const intents = new Map();
  if (domain.intent) {
    /** @type {Map<string, StampedOp[]>} */ const byClient = new Map();
    for (const stamped of entries) byClient.set(stamped.clientId, [...byClient.get(stamped.clientId) ?? [], stamped]);
    for (const own of byClient.values()) {
      let view = base;
      for (const stamped of own) {
        try {
          checkNames(stamped.op);
          intents.set(stamped, domain.intent(view, stamped.op));
          view = step(view, structuredClone(stamped.op));
        } catch (error) { refusal(error); }
      }
    }
  }
  let doc = base;
  /** @type {Map<string, { parts: unknown[], stamped: StampedOp, after: D }>} */ const winners = new Map();
  /** @type {StampedOp[]} */ const applied = [];
  /** @type {Rejection[]} */ const rejected = [...reused];
  /** @type {{ key: string, winner: StampedOp, loser: StampedOp, after: D }[]} */ const losses = [];
  const lose = (key, winner, { stamped: loser, after }) => {
    if (loser.clientId !== winner.clientId) losses.push({ key, winner, loser, after });
  };
  for (const stamped of entries) {
    const { op } = stamped;
    try {
      checkNames(op);
      const now = domain.rewrite ? domain.rewrite(doc, structuredClone(op), intents.get(stamped)) : op;
      if (now) doc = step(doc, structuredClone(now));
    } catch (error) {
      const { code, message } = refusal(error);
      rejected.push({ stamped, code, message });
      continue;
    }
    applied.push(stamped);
    const parts = target(op);
    if (!parts) continue;
    const key = JSON.stringify(parts);
    const old = winners.get(key);
    if (old) lose(key, stamped, old);
    if (parts[0] === 'pin') {
      // A pin writes or clears every place in its frame, so it replaces the places written there before it.
      for (const [placeKey, entry] of winners) {
        const [kind, section, frame] = entry.parts;
        if (kind !== 'place' || section !== op.section || frame !== op.frame) continue;
        lose(placeKey, stamped, entry);
        winners.delete(placeKey);
      }
    } else if (parts[0] === 'place') {
      // While a pin-frame that left the frame derived holds it, a place there writes every box and replaces it.
      const pinKey = JSON.stringify(['pin', op.section, op.frame]), holder = winners.get(pinKey);
      if (holder && domain.derived?.(holder.after, op)) {
        lose(pinKey, stamped, holder);
        winners.delete(pinKey);
      }
    }
    winners.set(key, { parts, stamped, after: doc });
  }
  const restores = losses.map(({ key, winner, loser, after }) => {
    let restoreOp = domain.restore ? domain.restore(loser.op, after, doc) : structuredClone(loser.op);
    try {
      if (restoreOp) step(doc, structuredClone(restoreOp));
    } catch (error) {
      refusal(error);
      restoreOp = null;
    }
    return { key, winner, loser, restoreOp };
  });
  return { doc, applied, rejected, restores };
}
