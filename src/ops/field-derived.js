// Derived Document Fields: formulas over doc.fields, evaluated in dependency order and planned onto bound blocks.
// Each public call reads its arguments through its own reader (field-derived-read.js), once, as own data, within one
// visit budget and depth limit; a read that fails is a finding, never a caller's getter or trap run twice.

import { fieldPath } from '../model/binding.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { analyze, applyOp, asText, compile, ordinary, scalar, sortBy } from './field-derived-eval.js';
import { apply, derivedReader, findingOf, hasOwn, list, push, put, record, refuse } from './field-derived-read.js';

/** @typedef {string | number | boolean | null} Scalar */
/** @typedef {'concat' | 'coalesce' | 'upper' | 'lower' | 'trim' | 'count' | 'round'} Transform */
/** @typedef {Scalar | {field: string}} Operand */
/** @typedef {string | {op: Transform, args: readonly Operand[]}} Formula */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {{surface: SurfaceInput, blockId: string, field: string}} Binding */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{op: 'template' | Transform, refs: string[]}} Source */
/** @typedef {{surface: ReturnType<typeof normalizeSurfaceId>, blockId: string, field: string, value: Scalar}} Update */
/** @typedef {import('./field-derived-read.js').Reader} Reader */

const trim = String.prototype.trim;
/** Each Tier-1 surface's place in a plan, taken at load. */
const RANK = /** @type {Record<string, number>} */ (record());
for (let i = 0; i < TIER1_SURFACE_IDS.length; i++) put(RANK, TIER1_SURFACE_IDS[i], i);

/** Return sorted groups of mutually dependent fields, including single-field cycles.
 * @param {Readonly<Record<string, Formula>>} definitions
 */
export function detectDerivedCycles(definitions) {
  const reader = derivedReader(), compiled = compile(reader, definitions);
  reader.walk(definitions, 'derived-definitions', 'definitions');
  return analyze(reader, compiled).cycles;
}

/** @param {Reader} reader @param {unknown} bindings @param {Record<string, Scalar>} computed @returns {Update[]} */
function propagation(reader, bindings, computed) {
  const rows = reader.view(bindings, 0, 'derived-binding', 'bindings');
  if (rows === undefined || !rows.list) refuse('derived-binding', 'bindings', 'Expected a list of surface bindings');
  reader.walk(bindings, 'derived-binding', 'bindings');
  const updates = record(), keys = list();
  for (let index = 0; index < rows.items.length; index++) {
    const path = `bindings[${index}]`;
    const row = reader.view(reader.item(rows, index, 'derived-binding', path), 1, 'derived-binding', path);
    const token = reader.at(row, 'surface', 'derived-binding', path);
    const blockId = reader.at(row, 'blockId', 'derived-binding', path);
    const field = /** @type {string} */ (reader.at(row, 'field', 'derived-binding', path));
    if (typeof blockId !== 'string' || !apply(trim, blockId, []) || !fieldPath(field))
      refuse('derived-binding', path, 'Expected a block ID and a safe field path');
    let surface;
    try { surface = normalizeSurfaceId(token); }
    catch { refuse('derived-binding', path, 'Expected a Web, Email or TUI surface'); }
    if (!hasOwn(computed, field)) continue;
    // The block ID's length comes first, so no block ID and field can spell another pair's key.
    const key = `${surface}:${blockId.length}:${blockId}${field}`;
    if (!hasOwn(updates, key)) push(keys, key);
    put(updates, key, { surface, blockId, field, value: computed[field] });
  }
  const plan = list();
  for (let i = 0; i < keys.length; i++) push(plan, updates[/** @type {string} */ (keys[i])]);
  // Every comparison costs a step, whether the surfaces already decide it or not.
  const by = (a, b) => reader.compare(RANK[a.surface], RANK[b.surface], 'derived-binding', 'bindings')
    || reader.compare(a.blockId, b.blockId, 'derived-binding', 'bindings')
    || reader.compare(a.field, b.field, 'derived-binding', 'bindings');
  sortBy(plan, by);
  return /** @type {Update[]} */ (ordinary(plan));
}

/** The stored value at `ref`, walked one own data slot at a time. @param {Reader} reader
 * @param {import('./field-derived-read.js').Raw} root @param {string} ref */
function stored(reader, root, ref) {
  const parts = fieldPath(ref);
  let raw = root, value;
  for (let i = 0; i < parts.length; i++) {
    value = reader.at(raw, parts[i], 'derived-doc', 'doc.fields');
    if (i + 1 === parts.length) break;
    raw = reader.view(value, i + 1, 'derived-doc', 'doc.fields');
    if (raw === undefined) return { __proto__: null, value: undefined, depth: 0 };
  }
  return { __proto__: null, value, depth: parts.length };
}

/** Evaluate formulas against the nested doc.fields record. Derived values are keyed by exact leaf path.
 * Every binding update belongs to one plan. A finding leaves both values and the plan empty.
 * @param {Readonly<Record<string, Formula>>} definitions @param {Record<string, unknown>} [doc]
 * @param {readonly Binding[]} [bindings]
 */
export function evaluateDerivedFields(definitions, doc = {}, bindings = []) {
  const reader = derivedReader();
  /** @type {Record<string, Source>} */ let sources = {};
  /** @type {Finding[]} */ const findings = [];
  /** @type {string[][]} */ let cycles = [];
  try {
    const root = reader.view(doc, 0, 'derived-doc', 'doc.fields');
    if (root === undefined || !root.plain)
      refuse('derived-doc', 'doc.fields', 'Expected a Document Field value record');
    reader.walk(doc, 'derived-doc', 'doc.fields');
    const compiled = compile(reader, definitions), { recipes, names } = compiled;
    reader.walk(definitions, 'derived-definitions', 'definitions');
    const graph = analyze(reader, compiled);
    cycles = graph.cycles;
    sources = {};
    for (let i = 0; i < names.length; i++) {
      const { op, refs } = recipes[names[i]];
      put(sources, names[i], { op, refs: ordinary(refs) });
    }
    for (let i = 0; i < cycles.length; i++) {
      let message = '';
      for (let m = 0; m < cycles[i].length; m++) message += `${m > 0 ? ', ' : ''}${cycles[i][m]}`;
      push(findings, { code: 'derived-cycle', path: `definitions.${cycles[i][0]}`, message });
    }
    const values = record(), depths = record();
    for (let i = 0; i < names.length; i++) {
      const refs = recipes[names[i]].refs, path = `definitions.${names[i]}`;
      for (let r = 0; r < refs.length; r++) {
        const ref = refs[r];
        if (hasOwn(recipes, ref)) continue;
        if (!hasOwn(values, ref)) {
          const found = stored(reader, root, ref);
          put(values, ref, found.value);
          put(depths, ref, found.depth);
        }
        const value = values[ref];
        if (value === undefined) push(findings, { code: 'derived-missing', path, message: `Missing field ${ref}` });
        else if (typeof value === 'number' && !scalar(value))
          push(findings, { code: 'derived-value', path, message: `Field ${ref} must be finite` });
      }
    }
    if (findings.length === 0) {
      /** @type {Record<string, Scalar>} */ const computed = {};
      for (let i = 0; i < graph.order.length; i++) {
        const field = graph.order[i], { op, args } = recipes[field], path = `definitions.${field}`;
        const inputs = list();
        let depth = 0;
        for (let a = 0; a < args.length; a++) {
          const arg = args[a];
          if (arg === null || typeof arg !== 'object') { push(inputs, arg); continue; }
          const ref = /** @type {{field: string}} */ (arg).field;
          if (a === 0 && !hasOwn(recipes, ref)) depth = /** @type {number} */ (depths[ref]);
          push(inputs, hasOwn(recipes, ref) ? computed[ref] : values[ref]);
        }
        const value = applyOp(reader, op, inputs, depth, path);
        if (!scalar(value)) refuse('derived-value', path, 'The derived value must be a finite scalar');
        if (typeof value === 'string') asText(value, path);
        put(computed, field, value);
      }
      const plan = propagation(reader, bindings, computed);
      return { ok: true, values: computed, order: graph.order, sources, cycles, findings, plan };
    }
  } catch (error) {
    const finding = findingOf(error);
    if (finding === undefined) throw error;
    push(findings, finding);
  }
  return { ok: false, values: {}, order: [], sources, cycles, findings, plan: [] };
}

/** Explain a field from the same evaluation used for propagation. Omit surface to see every destination.
 * Everything returned is a clean copy; a result that cannot be read as own data explains nothing.
 * @param {ReturnType<typeof evaluateDerivedFields>} result @param {string} field @param {SurfaceInput} [surface]
 */
export function explainDerivedValue(result, field, surface) {
  const target = surface === undefined ? undefined : normalizeSurfaceId(surface);
  const reader = derivedReader(), code = 'derived-result', path = 'result';
  const at = (raw, key, depth) => reader.view(reader.at(raw, key, code, path), depth, code, path);
  try {
    reader.view(surface === undefined ? undefined : target, 0, code, 'surface');
    reader.view(field, 0, code, 'field');
    if (typeof field !== 'string') return undefined;
    reader.walk(result, code, path);
    const raw = reader.view(result, 0, code, path);
    const sources = at(raw, 'sources', 1);
    if (sources === undefined || sources.list || !hasOwn(sources.data, field)) return undefined;
    const source = at(sources, field, 2), refs = at(source, 'refs', 3);
    if (source === undefined || refs === undefined || !refs.list) return undefined;
    const op = reader.copy(reader.at(source, 'op', code, path), code, path);
    const names = list();
    for (let i = 0; i < refs.items.length; i++) push(names, reader.copy(reader.item(refs, i, code, path), code, path));
    const rows = at(raw, 'plan', 1);
    if (rows === undefined || !rows.list) return undefined;
    const plan = list();
    for (let i = 0; i < rows.items.length; i++) {
      const row = reader.item(rows, i, code, path), slots = reader.view(row, 2, code, path);
      if (reader.at(slots, 'field', code, path) === field
          && (target === undefined || reader.at(slots, 'surface', code, path) === target))
        push(plan, reader.copy(row, code, path));
    }
    const ok = reader.at(raw, 'ok', code, path);
    const value = ok ? { value: reader.copy(reader.at(at(raw, 'values', 1), field, code, path), code, path) } : {};
    const findings = reader.copy(reader.at(raw, 'findings', code, path), code, path);
    return { field, op, refs: ordinary(names), ...value, plan: ordinary(plan), findings };
  } catch (error) {
    if (findingOf(error) === undefined) throw error;
    return undefined;
  }
}
