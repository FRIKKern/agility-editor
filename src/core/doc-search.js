import { resolveBlockValue } from '../model/binding.js';
import { applyBindingOp } from '../ops/binding.js';
import { OpRefused } from '../ops/place.js';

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

const PRIMARY = ['heading', 'text', 'content'];
const LABELS = ['title', 'label', 'caption', 'alt', 'attribution'];
const TEXT_TYPES = ['string', 'text', 'portableDoc'];
const CONTAINERS = ['slots', 'body', 'items', 'blocks', 'inline', 'runs', 'children'];

/** @param {unknown} value @param {string | number} key */
function own(value, key) {
  return value !== null && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** @param {SearchDoc} doc */
function treeOf(doc) {
  return 'section' in doc ? doc.section : doc;
}

/** @param {SearchDoc} doc @param {string} key */
function fieldOf(doc, key) {
  return 'section' in doc ? doc.schema.fields.find(({ name }) => name === key) : undefined;
}

/** @param {Field | undefined} field */
function isReadonly(field) {
  return field?.readonly === true || field?.readOnly === true;
}

/** @param {BlockTree} tree @param {number[]} [parent] @returns {Generator<{ block: SearchBlock, path: number[] }>} */
function* walk(tree, parent = []) {
  for (const [index, block] of tree.blocks.entries()) {
    const path = [...parent, index];
    yield { block, path };
    if (Array.isArray(block.blocks)) yield* walk(/** @type {BlockTree} */ (block), path);
  }
}

/** @param {unknown} value @param {Path} path @returns {Generator<Leaf>} */
function* leaves(value, path) {
  if (typeof value === 'string') {
    yield { path, text: value };
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) yield* leaves(own(value, i), [...path, i]);
  } else if (value !== null && typeof value === 'object') {
    for (const key of localKeys(value)) yield* leaves(own(value, key), [...path, key]);
  }
}

/** @param {object} value */
function localKeys(value) {
  const primary = PRIMARY.find((key) => own(value, key) != null);
  return [...(primary ? [primary] : []), ...LABELS, ...CONTAINERS];
}

/** @param {unknown} value @param {Field} field @returns {Generator<Leaf>} */
function* boundLeaves(value, field) {
  if (field?.type === 'image') yield* leaves(own(value, 'alt'), ['alt']);
  else if (!field || field.type === 'url' || TEXT_TYPES.includes(field.type)) yield* leaves(value, []);
}

/** @param {Query | string} query */
function matcher(query) {
  const q = typeof query === 'string' ? { text: query } : query;
  if (!q?.text) return;
  const literal = q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
  const pattern = q.wholeWord ? `(?<!${word})${literal}(?!${word})` : literal;
  const re = new RegExp(pattern, q.caseSensitive ? 'gu' : 'giu');
  return {
    ...q,
    /** @param {string} blockId @param {string} fieldKey @param {string} text @param {number} offset */
    spans(blockId, fieldKey, text, offset) {
      return Array.from(text.matchAll(re), ({ index, 0: match }) =>
        ({ blockId, fieldKey, start: offset + index, end: offset + index + match.length, match }));
    },
  };
}

/** @param {SearchDoc} doc @param {Query | string} query */
function* groups(doc, query) {
  const find = matcher(query);
  if (!find) return;
  for (const { block } of walk(treeOf(doc))) {
    if (find.role !== undefined && find.role !== (block.role ?? block.type)) continue;
    const boundKey = block.binding?.field;
    const field = fieldOf(doc, boundKey);
    const value = boundKey === undefined ? undefined : resolveBlockValue(block, 'section' in doc ? doc.doc : {});
    if (boundKey !== undefined && (find.fieldKey === undefined || find.fieldKey === boundKey)) {
      let offset = 0;
      const hits = Array.from(boundLeaves(value, field), ({ path, text }) => {
        const spans = find.spans(block.id, boundKey, text, offset);
        const hit = { path, text, spans, offset };
        offset += text.length + 1;
        return hit;
      }).filter(({ spans }) => spans.length);
      if (hits.length) yield { block, hits, boundKey, value };
    }
    if (find.fieldKey !== undefined) continue;
    const hidden = boundKey === undefined ? [] : !field || TEXT_TYPES.includes(field.type) ? PRIMARY : ['content'];
    const liveAlt = field?.type === 'image' && typeof own(value, 'alt') === 'string';
    const keys = localKeys(block).filter((key) =>
      key !== 'blocks' && !hidden.includes(key) && !(liveAlt && key === 'alt'));
    const hits = keys.flatMap((key) => [...leaves(own(block, key), [key])]).flatMap(({ path, text }) => {
      const spans = find.spans(block.id, path.join('.'), text, 0);
      return spans.length ? [{ path, text, spans, offset: 0 }] : [];
    });
    if (hits.length) yield { block, hits, boundKey: undefined, value: block };
  }
}

/**
 * Search literal text in block order, case-insensitive by default. Role defaults to the block type.
 * fieldKey filters by binding path. Spans use UTF-16 [start, end) offsets.
 * Structured field offsets count a line break between leaves.
 * @param {SearchDoc} doc @param {Query | string} query @returns {Match[]}
 */
export function searchBlocks(doc, query) {
  return Array.from(groups(doc, query)).flatMap(({ hits }) => hits.flatMap(({ spans }) => spans));
}

/** @param {unknown} value @param {Path} path @param {string} next @returns {unknown} */
function write(value, [key, ...rest], next) {
  if (key === undefined) return next;
  const child = write(own(value, key), rest, next);
  if (Array.isArray(value)) {
    const list = value.slice();
    list[key] = child;
    return list;
  }
  return { .../** @type {object} */ (value), [key]: child };
}

/** @param {string} text @param {Match[]} spans @param {number} offset @param {string} replacement */
function spliceHits(text, spans, offset, replacement) {
  let at = 0;
  const parts = [];
  for (const { start, end } of spans) {
    parts.push(text.slice(at, start - offset), replacement);
    at = end - offset;
  }
  parts.push(text.slice(at));
  return parts.join('');
}

/**
 * Plan one history gesture with one write per shared field.
 * failClosed refuses the batch on any readonly match.
 * @param {SearchDoc} doc @param {Query | string} query @param {string} replacement
 * @param {{ failClosed?: boolean }} [opts] @returns {Plan}
 */
export function planReplaceAll(doc, query, replacement, { failClosed = false } = {}) {
  if (typeof replacement !== 'string') throw new TypeError('Replacement must be a string');
  const matches = Array.from(groups(doc, query));
  const readonly = ({ boundKey }) => isReadonly(fieldOf(doc, boundKey));
  const skippedReadonly = matches.filter(readonly).flatMap(({ hits }) => hits.flatMap(({ spans }) => spans));
  if (failClosed && skippedReadonly.length) return { ok: false, reason: 'readonly', batch: null, skippedReadonly };

  /** @type {ReplaceOp[]} */ const ops = [];
  const seen = new Map();
  for (const group of matches) {
    const { block, hits, boundKey, value } = group;
    if (readonly(group) || seen.has(boundKey)) continue;
    const changed = hits.filter(({ spans }) => spans.some(({ match }) => match !== replacement));
    if (!changed.length) continue;
    const next = changed.reduce((v, { path, text, spans, offset }) =>
      write(v, path, spliceHits(text, spans, offset, replacement)), value);
    if (boundKey !== undefined) {
      const op = /** @type {SetValue} */ ({
        op: 'set-bound-value', id: block.id, fieldKey: boundKey, value: structuredClone(next),
      });
      applyBound(doc, block, op);
      ops.push(op);
      seen.set(boundKey, value);
    } else {
      const keys = new Set(changed.map(({ path }) => path[0]));
      const patch = Object.fromEntries([...keys].map((key) => [key, structuredClone(own(next, key))]));
      ops.push({ op: 'patch-block', id: block.id, patch });
    }
  }
  // Seeding a missing field must preserve a common fallback across aliases.
  if (seen.size && 'section' in doc) {
    for (const { block } of walk(doc.section)) {
      const key = block.binding?.field;
      if (seen.has(key) && seen.get(key) !== resolveBlockValue(block, doc.doc))
        throw new OpRefused('binding-value', 'One field has different fallbacks across blocks');
    }
  }
  const ifRev = doc._rev ?? ('section' in doc ? own(doc.doc, '_rev') : undefined);
  const batch = { label: 'Replace all', text: true, ops, ...(typeof ifRev === 'string' && { ifRev }) };
  return { ok: true, batch, skippedReadonly };
}

/** @param {SearchDoc} doc @param {SearchBlock} block @param {SetValue | BindingInverse} op */
function applyBound(doc, block, op) {
  if (!('section' in doc) || block.binding?.field !== op.fieldKey)
    throw new OpRefused('binding', 'The replacement needs its original document binding');
  if (isReadonly(fieldOf(doc, op.fieldKey))) throw new OpRefused('readonly', 'The document field is readonly');
  const result = applyBindingOp({ ...doc, section: { blocks: [block] } }, op);
  return {
    section: { ...doc, doc: result.state.doc },
    inverse: { ...result.inverse, id: block.id, fieldKey: op.fieldKey },
  };
}

/** @template {BlockTree} T @param {T} tree @param {number[]} path @param {SearchBlock} next @returns {T} */
function replaceInTree(tree, [index, ...rest], next) {
  const blocks = tree.blocks.slice();
  const child = /** @type {SearchBlock & BlockTree} */ (blocks[index]);
  blocks[index] = rest.length ? replaceInTree(child, rest, next) : next;
  return { ...tree, blocks };
}

/**
 * Adapter for one history transaction. Check the batch revision fence before applying.
 * @template {SearchDoc} D @param {D} doc @param {ReplaceOp | BindingInverse} op
 * @returns {{ section: D, inverse: Patch | BindingInverse }}
 */
export function applyReplaceOp(doc, op) {
  const tree = treeOf(doc);
  const targets = Array.from(walk(tree)).filter(({ block }) => block.id === op.id);
  if (targets.length !== 1) throw new OpRefused('block', 'A replacement must name one existing block');
  const [{ block, path }] = targets;
  if (op.op === 'set-bound-value') {
    const { section, inverse } = applyBound(doc, block, op);
    return { section: /** @type {D} */ (section), inverse };
  }
  if (op.op !== 'patch-block') throw new OpRefused('op', 'Expected a replacement op');
  const keys = Object.keys(op.patch);
  if (keys.some((key) => !Object.hasOwn(block, key) || !localKeys(block).includes(key) || key === 'blocks'))
    throw new OpRefused('patch', 'A replacement patch must update existing content slots');
  const next = replaceInTree(tree, path, { ...block, ...structuredClone(op.patch) });
  return {
    section: /** @type {D} */ ('section' in doc ? { ...doc, section: next } : next),
    inverse: { op: 'patch-block', id: op.id,
      patch: Object.fromEntries(keys.map((key) => [key, structuredClone(own(block, key))])) },
  };
}
