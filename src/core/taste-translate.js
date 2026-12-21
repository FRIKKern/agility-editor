// Checks a Layer 2 translation of a Web block tree to Mail or TUI against its source, and falls back to Layer 1. Each
// call reads its source, candidate and options once, through one reader (taste-translate-read.js), as own data: an
// accessor, a proxy trap that throws, a callable, a cycle or a lying list anywhere in them is one `unreadable-input`
// violation, and a read past the budget or depth limit one `read-limit` violation, never a thrown trap or a partial
// verdict. The checks then run over those snapshots with built-ins taken at load (taste-translate-checks.js).
import { checkCopy, checkHeading, checkOrder, checkRefs, layoutChanged, primaryCopy, readRefs, blockType, heading }
  from './taste-translate-checks.js';
import { BAD, reader } from './taste-translate-read.js';
import { apply, isList, isRec, prop, push, table, tGet, text, tHas, tSet } from './taste-translate-text.js';
import { fieldPath, isFieldType } from '../model/binding.js';

/** @typedef {{code: string, path: string, message: string, blockId?: string}} Violation */
/** @typedef {import('./taste-translate-checks.js').Context} Context */

/** The schema's fields by name, or an empty table and a violation. @param {Context} ctx */
function fieldsOf(schema, path, ctx) {
  const fields = table();
  if (schema === undefined) return fields;
  const list = prop(schema, 'fields');
  if (isList(list)) {
    let valid = true;
    for (let i = 0; i < list.length && valid; i++) {
      ctx.tick();
      valid = fieldPath(prop(list[i], 'name')) && isFieldType(list[i].type);
    }
    if (valid) {
      for (let i = 0; i < list.length; i++) tSet(fields, list[i].name, list[i].type);
      if (fields.keys.length === list.length) return fields;
    }
  }
  ctx.report('invalid-schema', path, 'Invalid schema.');
  return table();
}

/** Each block with a type and a unique id, in reading order, by id. @param {Context} ctx */
function index(root, path, ctx) {
  const blocks = table();
  function visit(list, at, parent) {
    if (!isList(list) || (!parent && !list.length)) {
      ctx.report('invalid-blocks', at, 'Expected a block list.');
      return;
    }
    for (let i = 0; i < list.length; i++) {
      ctx.tick();
      const block = list[i], path = `${at}[${i}]`;
      if (!isRec(block) || !text(block.id) || !text(blockType(block)) || tHas(blocks, block.id)) {
        ctx.report('invalid-block', path, 'Expected a type and unique id.');
        continue;
      }
      const entry = { __proto__: null, block, path, parent, index: blocks.keys.length, end: 0 };
      tSet(blocks, block.id, entry);
      if (block.blocks !== undefined) visit(block.blocks, `${path}.blocks`, block.id);
      entry.end = blocks.keys.length;
    }
  }
  visit(root.blocks, `${path}.blocks`, undefined);
  return blocks;
}

/** The source ids the ledger explains. @param {Context} ctx */
function readLedger(rows, blocks, ctx) {
  const covered = table();
  const path = 'candidate.adaptations';
  if (!isList(rows)) ctx.report('missing-adaptations', path, 'Missing adaptations ledger.');
  else for (let i = 0; i < rows.length; i++) {
    ctx.tick();
    const row = rows[i], id = prop(row, 'blockId');
    if (tHas(blocks, id) && text(row.kind) && text(row.reason)) tSet(covered, id, true);
    else ctx.report('invalid-adaptation', `${path}[${i}]`, 'Expected a block id, kind and reason.');
  }
  return covered;
}

/** The checks over the snapshots. @param {Context} ctx */
function check(sourceDoc, candidateIR, options, ctx) {
  const source = index(sourceDoc, 'source', ctx);
  const target = index(candidateIR, 'candidate', ctx);
  const covered = readLedger(candidateIR.adaptations, source, ctx);
  const sourceSchema = fieldsOf(prop(options, 'sourceSchema') ?? sourceDoc.schema, 'source.schema', ctx);
  const targetSchema = candidateIR.schema === undefined
    ? sourceSchema : fieldsOf(candidateIR.schema, 'candidate.schema', ctx);
  checkRefs(readRefs(sourceDoc, sourceSchema, 'source', ctx),
    readRefs(candidateIR, targetSchema, 'candidate', ctx), 'candidate.boundFieldRefs', ctx, undefined);
  let level = 0;
  for (let i = 0; i < target.keys.length; i++) level = checkHeading(tGet(target, target.keys[i]), level, ctx);
  for (let i = 0; i < source.keys.length; i++) {
    const { block, parent, path } = tGet(source, source.keys[i]);
    const next = tGet(target, block.id);
    const refs = readRefs(block, sourceSchema, path, ctx);
    if (!next) {
      ctx.report('block-lost', path, 'A source block is missing.', block.id);
      continue;
    }
    checkRefs(refs, readRefs(next.block, targetSchema, next.path, ctx), next.path, ctx, block.id);
    if (heading(block) && !heading(next.block)) ctx.report('heading-lost', next.path, 'Heading lost.', block.id);
    checkCopy(block, next.block, next.path, ctx);
    const changed = blockType(block) !== blockType(next.block) || parent !== next.parent ||
      typeof primaryCopy(block) !== typeof primaryCopy(next.block) || layoutChanged(block, next.block, ctx);
    if (changed && !tHas(covered, block.id))
      ctx.report('unexplained-adaptation', next.path, 'Adaptation lacks a rationale.', block.id);
  }
  checkOrder(source, target, ctx);
}

/**
 * Trees use ordered blocks with stable ids. keepTogether joins a reading group, subtree or next sibling.
 * boundFieldRefs uses names or {field, mode?, type?, fallback?}. Candidate inherits the source schema by default.
 * @param {unknown} sourceDoc @param {unknown} candidateIR @param {string} targetSurface
 * @param {{sourceSchema?: unknown}} [opts]
 * @returns {{ok: boolean, violations: Violation[]}}
 */
export function evaluateTasteTranslation(sourceDoc, candidateIR, targetSurface, opts = {}) {
  /** @type {Violation[]} */
  const violations = [];
  /** @type {import('./taste-translate-checks.js').Report} */
  const report = (code, path, message, blockId) => {
    push(violations, blockId === undefined ? { code, path, message } : { code, path, message, blockId });
  };
  if (targetSurface !== 'mail' && targetSurface !== 'tui') {
    report('unsupported-surface', 'targetSurface', 'Expected Mail or TUI.');
  }
  const reads = reader();
  let at = 'targetSurface';
  try {
    reads.tick();
    at = 'source';
    const source = reads.data(sourceDoc);
    at = 'candidate';
    const candidate = reads.data(candidateIR);
    at = 'opts';
    const options = reads.data(opts);
    const read = [source, candidate, options], paths = ['source', 'candidate', 'opts'];
    let unreadable = false;
    for (let i = 0; i < read.length; i++) {
      if (read[i] !== BAD) continue;
      report('unreadable-input', paths[i], 'Expected own data with no accessors, traps, callables or cycles.');
      unreadable = true;
    }
    if (unreadable) return { ok: false, violations };
    if (!isRec(source) || !isRec(candidate)) {
      report('invalid-tree', 'blocks', 'Expected block trees.');
      return { ok: false, violations };
    }
    const surface = prop(candidate, 'surface');
    const named = surface !== null && typeof surface === 'object' ? reads.origin(surface) : surface;
    if (surface !== undefined && named !== targetSurface)
      report('surface-mismatch', 'candidate.surface', 'Wrong candidate surface.');
    at = 'translation';
    check(source, candidate, options, { __proto__: null, report, tick: reads.tick });
  } catch (error) {
    if (!reads.stopped(error)) throw error;
    report('read-limit', at, reads.why());
  }
  return { ok: violations.length === 0, violations };
}

/**
 * @template Source, Candidate, Fallback
 * @param {Source} sourceDoc @param {Candidate} candidateIR @param {string} targetSurface
 * @param {(source: Source, surface: string) => Fallback} deterministicFallbackFn
 */
export function translateWithTasteOrFallback(sourceDoc, candidateIR, targetSurface, deterministicFallbackFn) {
  const { ok, violations } = evaluateTasteTranslation(sourceDoc, candidateIR, targetSurface);
  return ok ? { ir: candidateIR, usedFallback: false, violations }
    : { ir: apply(deterministicFallbackFn, undefined, [sourceDoc, targetSurface]), usedFallback: true, violations };
}
