import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {string | number | boolean | null} Scalar */
/** @typedef {'concat' | 'coalesce' | 'upper' | 'lower' | 'trim' | 'count' | 'round'} Transform */
/** @typedef {Scalar | {field: string}} Operand */
/** @typedef {string | {op: Transform, args: readonly Operand[]}} Formula */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {{surface: SurfaceInput, blockId: string, field: string}} Binding */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{op: 'template' | Transform, refs: string[], args: Operand[]}} Recipe */
/** @typedef {{surface: ReturnType<typeof normalizeSurfaceId>, blockId: string, field: string, value: Scalar}} Update */

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const own = (value, key) => value && typeof value === 'object'
  ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
const scalar = (/** @type {unknown} */ value) => value === null || typeof value === 'string'
  || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
const TEXT_LIMIT = 1_000_000;
class Refusal extends Error {
  constructor(finding) {
    super(finding.message);
    this.finding = finding;
  }
}
/** @returns {never} */
function refuse(code, path, message) { throw new Refusal({ code, path, message }); }

/** @param {string} template @param {string} path @returns {Operand[]} */
function templateArgs(template, path) {
  const args = [];
  let cursor = 0;
  for (let start = template.indexOf('{{'); start !== -1; start = template.indexOf('{{', cursor)) {
    const end = template.indexOf('}}', start + 2);
    const field = end === -1 ? '' : template.slice(start + 2, end).trim();
    if (!fieldPath(field)) refuse('derived-template', path, 'A placeholder needs a closed, safe field path');
    args.push(template.slice(cursor, start), { field });
    cursor = end + 2;
  }
  args.push(template.slice(cursor));
  return args;
}

/** @param {unknown} value @param {string} path @returns {Operand[]} */
function transformArgs(value, path) {
  const args = own(value, 'args');
  const op = own(value, 'op');
  const variadic = op === 'concat' || op === 'coalesce';
  const unary = op === 'upper' || op === 'lower' || op === 'trim' || op === 'count' || op === 'round';
  if (!isDataRecord(value) || !Array.isArray(args) || !(variadic || unary)
      || (variadic ? args.length === 0 : args.length !== 1))
    refuse('derived-formula', path, 'Expected a supported transform and its arguments');
  const operands = [];
  for (let index = 0; index < args.length; index++) {
    const operand = own(args, index);
    const field = own(operand, 'field');
    if (scalar(operand)) operands.push(operand);
    else if (isDataRecord(operand) && fieldPath(field)) operands.push({ field });
    else refuse('derived-operand', path, 'Expected a finite scalar or a safe field reference');
  }
  return operands;
}

/** @param {Readonly<Record<string, Formula>>} definitions */
function compile(definitions) {
  if (!isDataRecord(definitions)) refuse('derived-definitions', 'definitions', 'Expected formulas keyed by field path');
  /** @type {Map<string, Recipe>} */ const recipes = new Map();
  for (const field of Object.keys(definitions).sort()) {
    const path = `definitions.${field}`;
    if (!fieldPath(field)) refuse('derived-field', path, 'Expected a safe field path');
    const value = own(definitions, field);
    const template = typeof value === 'string';
    const args = template ? templateArgs(value, path) : transformArgs(value, path);
    const refs = [...new Set(args.flatMap((arg) => arg !== null && typeof arg === 'object' ? [arg.field] : []))];
    recipes.set(field, { op: template ? 'template' : own(value, 'op'), refs, args });
  }
  return recipes;
}

/** Iterative Tarjan traversal in dependency-first order. @param {Map<string, Recipe>} recipes */
function analyze(recipes) {
  const seen = new Map();
  const active = [], stack = [], order = [], cycles = [];
  function enter(field) {
    const node = { field, index: seen.size, low: seen.size, refs: recipes.get(field).refs.values(), active: true };
    seen.set(field, node);
    active.push(node);
    stack.push(node);
  }
  for (const field of recipes.keys()) {
    if (seen.has(field)) continue;
    enter(field);
    while (stack.length) {
      const node = stack.at(-1);
      const ref = node.refs.next();
      if (!ref.done) {
        if (!recipes.has(ref.value)) continue;
        const dependency = seen.get(ref.value);
        if (!dependency) enter(ref.value);
        else if (dependency.active) node.low = Math.min(node.low, dependency.index);
        continue;
      }
      stack.pop();
      const parent = stack.at(-1);
      if (parent) parent.low = Math.min(parent.low, node.low);
      if (node.low !== node.index) continue;
      const members = [];
      let member;
      do {
        member = active.pop();
        member.active = false;
        members.push(member.field);
      } while (member !== node);
      if (members.length > 1 || recipes.get(node.field).refs.includes(node.field)) cycles.push(members.sort());
      else order.push(node.field);
    }
  }
  return { order, cycles: cycles.sort((a, b) => compare(a[0], b[0])) };
}

/** Return sorted groups of mutually dependent fields, including single-field cycles.
 * @param {Readonly<Record<string, Formula>>} definitions
 */
export function detectDerivedCycles(definitions) { return analyze(compile(definitions)).cycles; }

/** @param {unknown} value @param {string} path */
function asText(value, path) {
  if (!scalar(value)) refuse('derived-value', path, 'Expected a finite scalar for text');
  const text = value === null ? '' : String(value);
  if (text.length > TEXT_LIMIT) refuse('derived-length', path, 'Derived text exceeds one million UTF-16 units');
  return text;
}

/** @param {Recipe['op']} op @param {unknown[]} args @param {string} path @returns {Scalar} */
function apply(op, args, path) {
  const [first] = args;
  switch (op) {
    case 'template':
    case 'concat': {
      let length = 0;
      return args.map((value) => {
        const text = asText(value, path);
        length += text.length;
        if (length > TEXT_LIMIT) refuse('derived-length', path, 'Derived text exceeds one million UTF-16 units');
        return text;
      }).join('');
    }
    case 'coalesce':
      if (!args.every(scalar)) refuse('derived-value', path, 'Coalesce needs finite scalars');
      return /** @type {Scalar} */ (args.find((value) => value !== null && value !== '') ?? null);
    case 'upper': return asText(first, path).toUpperCase();
    case 'lower': return asText(first, path).toLowerCase();
    case 'trim': return asText(first, path).trim();
    case 'count': {
      if (Array.isArray(first)) return own(first, 'length');
      if (typeof first !== 'string') refuse('derived-value', path, 'Count needs a string or a list');
      let count = 0;
      for (const character of first) count++;
      return count;
    }
    case 'round':
      if (typeof first !== 'number' || !Number.isFinite(first))
        refuse('derived-value', path, 'Round needs a finite number');
      return Math.round(first) || 0;
  }
}
/** @param {readonly Binding[]} bindings @param {Record<string, Scalar>} computed @returns {Update[]} */
function propagation(bindings, computed) {
  if (!Array.isArray(bindings)) refuse('derived-binding', 'bindings', 'Expected a list of surface bindings');
  const updates = new Map();
  for (let index = 0; index < bindings.length; index++) {
    const row = own(bindings, index);
    const token = own(row, 'surface'), blockId = own(row, 'blockId'), field = own(row, 'field');
    const path = `bindings[${index}]`;
    if (typeof blockId !== 'string' || !blockId.trim() || !fieldPath(field))
      refuse('derived-binding', path, 'Expected a block ID and a safe field path');
    let surface;
    try { surface = normalizeSurfaceId(token); }
    catch { refuse('derived-binding', path, 'Expected a Web, Email or TUI surface'); }
    if (Object.hasOwn(computed, field))
      updates.set(JSON.stringify([surface, blockId, field]), { surface, blockId, field, value: computed[field] });
  }
  const rank = (surface) => TIER1_SURFACE_IDS.indexOf(surface);
  return [...updates.values()].sort((a, b) => rank(a.surface) - rank(b.surface)
    || compare(a.blockId, b.blockId) || compare(a.field, b.field));
}

/** Evaluate formulas against the nested doc.fields record. Derived values are keyed by exact leaf path.
 * Every binding update belongs to one plan. A finding leaves both values and the plan empty.
 * @param {Readonly<Record<string, Formula>>} definitions @param {Record<string, unknown>} [doc]
 * @param {readonly Binding[]} [bindings]
 */
export function evaluateDerivedFields(definitions, doc = {}, bindings = []) {
  /** @type {Record<string, Pick<Recipe, 'op' | 'refs'>>} */ let sources = {};
  /** @type {Finding[]} */ const findings = [];
  let cycles = [];
  try {
    if (!isDataRecord(doc)) refuse('derived-doc', 'doc.fields', 'Expected a Document Field value record');
    const recipes = compile(definitions);
    const graph = analyze(recipes);
    cycles = graph.cycles;
    sources = Object.fromEntries([...recipes].map(([field, { op, refs }]) => [field, { op, refs }]));
    for (const group of cycles)
      findings.push({ code: 'derived-cycle', path: `definitions.${group[0]}`, message: group.join(', ') });
    const stored = new Map();
    for (const [field, { refs }] of recipes) {
      for (const ref of refs) {
        if (recipes.has(ref)) continue;
        if (!stored.has(ref)) stored.set(ref, fieldPath(ref).reduce(own, doc));
        const value = stored.get(ref);
        const path = `definitions.${field}`;
        if (value === undefined) findings.push({ code: 'derived-missing', path, message: `Missing field ${ref}` });
        else if (typeof value === 'number' && !Number.isFinite(value))
          findings.push({ code: 'derived-value', path, message: `Field ${ref} must be finite` });
      }
    }
    if (!findings.length) {
      /** @type {Record<string, Scalar>} */ const values = {};
      for (const field of graph.order) {
        const { op, args } = recipes.get(field);
        const path = `definitions.${field}`;
        const inputs = args.map((arg) => arg !== null && typeof arg === 'object'
          ? recipes.has(arg.field) ? values[arg.field] : stored.get(arg.field) : arg);
        const value = apply(op, inputs, path);
        if (!scalar(value)) refuse('derived-value', path, 'The derived value must be a finite scalar');
        if (typeof value === 'string') asText(value, path);
        values[field] = value;
      }
      return { ok: true, values, order: graph.order, sources, cycles, findings, plan: propagation(bindings, values) };
    }
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    findings.push(error.finding);
  }
  return { ok: false, values: {}, order: [], sources, cycles, findings, plan: [] };
}

/** Explain a field from the same evaluation used for propagation. Omit surface to see every destination.
 * @param {ReturnType<typeof evaluateDerivedFields>} result @param {string} field @param {SurfaceInput} [surface]
 */
export function explainDerivedValue(result, field, surface) {
  const target = surface === undefined ? undefined : normalizeSurfaceId(surface);
  if (!Object.hasOwn(result.sources, field)) return undefined;
  const { op, refs } = result.sources[field];
  const plan = result.plan.filter((row) => row.field === field && (target === undefined || row.surface === target));
  return {
    field, op, refs: [...refs], ...(result.ok && { value: result.values[field] }), plan, findings: result.findings,
  };
}
