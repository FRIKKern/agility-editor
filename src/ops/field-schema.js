// Field schemas, their diffs and migrations. Each call reads its arguments once, as JSON, through one reader
// (field-schema-read.js) and then works on those snapshots alone: no caller object is read twice or handed on, and
// its own steps call only built-ins taken at load. What it returns is fresh data, but a block it leaves as it was.
import { bindingFinding, projectBlock } from '../model/binding.js';
import { asBlock, asSchema, indexBlocks, inlineValue, retarget, rewrite } from './field-schema-blocks.js';
import { tighter, validateSnap } from './field-schema-check.js';
import {
  at, clone, copyRecord, fail, has, isList, isRecord, keys, push, put, record, serialize, sorted, table, text,
} from './field-schema-data.js';
import { BAD, reader } from './field-schema-read.js';

/** @typedef {import('../model/binding.js').FieldSchema & {
 * key?: string, default?: unknown, constraints?: Record<string, number> }} DynamicField */
/** @typedef {{blockId: string, from: string | null, to: string | null, value?: unknown}} Decision */
/** @typedef {{renames?: Record<string, string>, ledger?: Decision[]}} Options */
/** @typedef {ReturnType<typeof reader>} Reader */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {{ kind: string, field: string, to: string | null }} Change */
/** @typedef {{ blockId: string, from: string | null, to: string | null, kinds: string[], status: string }} Impact */
/** @typedef {{ type: string, fields: DynamicField[] }} Schema */
/** @typedef {{ source: string, after: Schema, opts: Options, changes: Change[], impacts: Impact[] }} Plan */
/** @typedef {{ to: unknown, kinds: string[] }} Affected */

/** @param {string} a @param {string} b */
const ordered = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** Runs `body` with this call's reader; a read past its budget or depth is refused as data.
 * @template T @param {(read: Reader) => T} body @returns {T} */
function guarded(body) {
  const read = reader();
  try {
    return body(read);
  } catch (error) {
    if (read.stopped(error)) fail('data', read.why());
    throw error;
  }
}

/** @param {unknown} schema @returns {import('../model/types.js').Finding[]} */
export function validateFieldSchema(schema) {
  const read = reader();
  try {
    return validateSnap(read.json(schema, 0));
  } catch (error) {
    if (read.stopped(error)) return [{ code: 'schema-data', path: '', message: read.why() }];
    throw error;
  }
}

/** @param {unknown} schema */
function byName(schema) {
  /** @type {import('./field-schema-data.js').Table<Record<string, unknown>>} */ const found = table();
  const fields = /** @type {Record<string, unknown>[]} */ (at(schema, 'fields'));
  for (let i = 0; i < fields.length; i++) found.set(at(fields[i], 'name'), fields[i]);
  return found;
}

/** @param {unknown} before @param {unknown} after @param {unknown} blocks @param {unknown} renames
 * @param {boolean} plainRenames @param {unknown} ledger */
function inspect(before, after, blocks, renames, plainRenames, ledger) {
  /** @param {unknown} schema */
  const check = (schema) => {
    const findings = validateSnap(schema);
    if (findings.length > 0) fail(findings[0].code, findings[0].message);
  };
  check(before);
  check(after);
  const prior = byName(before), next = byName(after), renamed = table(), names = table();
  if (!plainRenames) fail('rename', 'invalid map');
  if (renames === BAD) fail('data', 'invalid JSON');
  const pairs = keys(/** @type {object} */ (renames));
  for (let i = 0; i < pairs.length; i++) names.set(pairs[i], at(renames, pairs[i]));
  for (let i = 0; i < names.order.length; i++) {
    const from = names.order[i], to = names.get(from);
    if (!prior.has(from) || !next.has(to) || next.has(from) || prior.has(to) || renamed.has(to))
      fail('rename', 'invalid pair');
    renamed.set(to, true);
  }
  /** @type {Change[]} */ const changes = [];
  /** @type {Impact[]} */ const impacts = [];
  /** @type {import('./field-schema-data.js').Table<Affected>} */ const affected = table();
  for (let i = 0; i < prior.order.length; i++) {
    const name = prior.order[i], from = prior.get(name), to = next.get(names.get(name) ?? name);
    /** @type {string[]} */ const kinds = [];
    if (!to) push(kinds, 'removed');
    else {
      if (name !== at(to, 'name')) push(kinds, 'renamed');
      if (at(from, 'type') !== at(to, 'type')) push(kinds, 'type-changed');
      if (tighter(from, to)) push(kinds, 'constraint-tightened');
    }
    const target = to ? text(at(to, 'name')) : null;
    for (let k = 0; k < kinds.length; k++) push(changes, { kind: kinds[k], field: text(name), to: target });
    if (kinds.length > 0) affected.set(name, /** @type {Affected} */ ({ __proto__: null, to, kinds }));
  }
  for (let i = 0; i < next.order.length; i++) {
    const name = next.order[i];
    if (!prior.has(name) && !renamed.has(name)) push(changes, { kind: 'added', field: text(name), to: text(name) });
  }
  if (ledger !== undefined && !isList(ledger)) fail('ledger', 'invalid ledger');
  const decisions = table(), entries = isList(ledger) ? ledger : [];
  for (let i = 0; i < entries.length; i++) decisions.set(at(entries[i], 'blockId'), entries[i]);
  if (isList(ledger) && decisions.size() !== ledger.length) fail('ledger', 'duplicate entry');
  /** @type {import('./field-schema-data.js').Table<unknown>} */ const edits = table();
  const index = indexBlocks(blocks);
  for (let i = 0; i < index.order.length; i++) {
    const blockId = index.order[i], block = index.get(blockId);
    const error = bindingFinding(asBlock(block), asSchema(before), 'binding');
    if (error) fail(error.code, error.message);
    const from = at(at(block, 'binding'), 'field') ?? null, change = affected.get(from);
    const decision = decisions.get(blockId);
    if (!change && !decision) continue;
    const to = decision ? at(decision, 'to') : at(change.to, 'name') ?? null;
    const field = next.get(to);
    let edit;
    if (decision) {
      decisions.drop(blockId);
      if (at(decision, 'from') !== from) fail('ledger', `wrong source for ${text(blockId)}`);
      const replacement = has(decision, 'value');
      if (from === null && field && !prior.has(to) && !renamed.has(to) && !replacement && has(field, 'default')) {
        const bound = copyRecord(block), link = record();
        put(link, 'field', to);
        put(bound, 'binding', link);
        if (!bindingFinding(asBlock(bound), asSchema(after), 'binding')) edit = bound;
      } else if (change && to === null && !replacement) {
        edit = copyRecord(projectBlock(asBlock(block), record()), 'binding');
      } else if (change) edit = retarget(block, prior.get(from), field, after, decision);
      if (!edit) fail('ledger', `invalid decision on ${text(blockId)}`);
    } else edit = retarget(block, prior.get(from), field, after);
    if (edit && edit !== block) edits.set(blockId, edit);
    const status = edit ? (to === null ? 'unbound' : 'retained') : 'needs-decision';
    push(impacts, { blockId: text(blockId), from: /** @type {string | null} */ (from),
      to: /** @type {string | null} */ (to), kinds: change ? change.kinds : ['added'], status });
  }
  if (decisions.size() > 0) fail('ledger', 'unknown block');
  const byField = sorted(changes, (a, b) => ordered(a.field, b.field) || ordered(a.kind, b.kind));
  const byBlock = sorted(impacts, (a, b) => ordered(a.blockId, b.blockId));
  for (let i = 0; ledger && i < byBlock.length; i++) {
    const orphan = byBlock[i];
    if (orphan.status === 'needs-decision') fail('orphan-binding', `decision needed on ${text(orphan.blockId)}`);
  }
  return { __proto__: null, changes: byField, impacts: byBlock, edits };
}

/** The renames and ledger of options read as JSON, the ledger an empty list unless they name one.
 * @param {unknown} opts */
function merged(opts) {
  const all = record();
  put(all, 'ledger', []);
  const names = isRecord(opts) ? keys(opts) : [];
  for (let i = 0; i < names.length; i++) put(all, names[i], at(opts, names[i]));
  const renames = has(all, 'renames') ? all.renames : record();
  return { __proto__: null, renames, plain: isRecord(renames), ledger: all.ledger };
}

/** @param {unknown} before @param {unknown} after @param {unknown} blocks @param {unknown} opts @returns {Plan} */
function planWith(before, after, blocks, opts) {
  const { renames, plain, ledger } = merged(opts);
  const { changes, impacts } = inspect(before, after, blocks, renames, plain, ledger);
  return { source: serialize([before, blocks]), after: /** @type {Schema} */ (clone(after)),
    opts: /** @type {Options} */ (clone(opts)), changes: clone(changes), impacts: clone(impacts) };
}

/** @param {unknown} before @param {unknown} after @param {unknown} docBlocks @param {unknown} [renames]
 * @returns {{ changes: Change[], impacts: Impact[] }} */
export function diffFieldSchemas(before, after, docBlocks, renames = undefined) {
  return guarded((read) => {
    const old = read.json(before, 0), next = read.json(after, 0), blocks = read.json(docBlocks, 0);
    const map = renames === undefined ? record() : read.json(renames, 0);
    const plain = renames === undefined || read.plain(renames);
    const { changes, impacts } = inspect(old, next, blocks, map, plain, undefined);
    return { changes: clone(changes), impacts: clone(impacts) };
  });
}

/** Use null for unbound. @param {unknown} before @param {unknown} after @param {unknown} docBlocks
 * @param {Options} [opts] @returns {Plan} */
export function planSchemaMigration(before, after, docBlocks, opts = undefined) {
  return guarded((read) => {
    const options = opts === undefined ? record() : read.json(opts, 0);
    if (options === BAD) fail('data', 'invalid JSON');
    return planWith(read.json(before, 0), read.json(after, 0), read.json(docBlocks, 0), options);
  });
}

/** @template B @param {unknown} schema @param {B} docBlocks @param {Plan} plan
 * @returns {{ schema: Schema, docBlocks: B }} */
export function applySchemaMigration(schema, docBlocks, plan) {
  return guarded((read) => {
    const before = read.json(schema, 0), blocks = read.json(docBlocks, 0);
    if (before === BAD || blocks === BAD) fail('data', 'invalid JSON');
    const saved = read.json(plan, 0);
    if (saved === BAD || at(saved, 'source') !== serialize([before, blocks])) fail('stale-plan', 'stale inputs');
    if (!has(saved, 'opts')) fail('data', 'invalid JSON');
    const { renames, plain, ledger } = merged(at(saved, 'opts'));
    const after = has(saved, 'after') ? at(saved, 'after') : BAD;
    const { edits } = inspect(before, after, blocks, renames, plain, ledger);
    const rewritten = edits.size() > 0 ? rewrite(/** @type {unknown[]} */ (blocks), edits, read.origin) : docBlocks;
    return { schema: /** @type {Schema} */ (clone(after)), docBlocks: /** @type {B} */ (rewritten) };
  });
}

/** @param {unknown} schema @param {unknown} docBlocks @param {string} blockId @param {DynamicField} field
 * @returns {Plan} */
export function createFieldFromBlock(schema, docBlocks, blockId, field) {
  return guarded((read) => {
    const spec = read.json(field, 0);
    if (spec === BAD) fail('data', 'invalid JSON');
    const blocks = read.json(docBlocks, 0), block = indexBlocks(blocks).get(blockId);
    if (!block || at(block, 'binding')) fail('create-field', 'block must be unbound');
    const entry = copyRecord(spec);
    put(entry, 'default', inlineValue(block, spec));
    const before = read.json(schema, 0), fields = at(before, 'fields');
    if (before === BAD) fail('schema-data', 'invalid JSON');
    if (!isRecord(before) || !isList(fields)) fail('field-schema', 'invalid schema');
    const after = copyRecord(before), list = [], decision = record(), ledger = [], opts = record();
    for (let i = 0; i < fields.length; i++) push(list, fields[i]);
    push(list, entry);
    put(after, 'fields', list);
    put(decision, 'blockId', blockId);
    put(decision, 'from', null);
    put(decision, 'to', at(spec, 'name'));
    push(ledger, decision);
    put(opts, 'ledger', ledger);
    const options = read.json(opts, 0);
    if (options === BAD) fail('data', 'invalid JSON');
    return planWith(before, read.json(after, 0), blocks, options);
  });
}
