const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const FIELD_MODES = new Map([
  ['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value'],
]);
const MODES = new Set(FIELD_MODES.values());
const SEGMENT = /^[A-Za-z_][\w-]*$/;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

/** @typedef {(typeof SURFACES)[number]} Surface */
/** @typedef {{ name: string, type: string, required?: boolean }} Field */
/** @typedef {{ blockId: string, slot: string, field: string, mode: string }} Binding */
/** @typedef {{ web: readonly Binding[], tui: readonly Binding[] } &
 *   ({ email: readonly Binding[] } | { mail: readonly Binding[] })} SurfaceBindings */
/** @typedef {{ fields: readonly Field[], surfaces: SurfaceBindings }} Graph */
/** @typedef {{ code: string, path: string, surface?: Surface, blockId?: string, slot?: string, field?: string,
 *   expected?: string | boolean, actual?: string | boolean }} Failure */
/** @typedef {(code: string, path: string, details?: Omit<Failure, 'code' | 'path'>) => void} Report */

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const named = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
const fieldPath = (value) => typeof value === 'string' && value.split('.').every((part) =>
  SEGMENT.test(part) && !UNSAFE.has(part));

function own(value, key, absent = undefined) {
  const property = Object.getOwnPropertyDescriptor(value, key);
  if (!property) return absent;
  return Object.hasOwn(property, 'value') ? property.value : undefined;
}

function rows(value) {
  if (!Array.isArray(value)) return;
  const length = own(value, 'length');
  if (!Number.isInteger(length) || length < 0 || length > 0xffffffff) return;
  const result = [];
  for (let index = 0; index < length; index++) {
    const row = own(value, index);
    if (row === undefined) return;
    result.push(row);
  }
  return result;
}

/** @param {unknown} value @param {string} path @param {Report} report */
function readFields(value, path, report) {
  /** @type {Map<string, { type: string, required: boolean }>} */
  const fields = new Map();
  const list = rows(value);
  if (!list) report('invalid-field-inventory', path);
  for (const [index, row] of (list ?? []).entries()) {
    const at = `${path}[${index}]`;
    if (!record(row)) {
      report('invalid-field', at);
      continue;
    }
    const name = own(row, 'name');
    const type = own(row, 'type');
    const required = own(row, 'required', false);
    if (!fieldPath(name) || !FIELD_MODES.has(type) || typeof required !== 'boolean') {
      report('invalid-field', at);
    } else if (fields.has(name)) report('duplicate-field', at, { field: name });
    else fields.set(name, { type, required });
  }
  return fields;
}

/** @param {unknown[]} list @param {Surface} surface @param {string} path @param {Report} report */
function readBindings(list, surface, path, report) {
  /** @type {Map<string, Binding>} */
  const targets = new Map();
  for (const [index, row] of list.entries()) {
    const at = `${path}[${index}]`;
    if (!record(row)) {
      report('invalid-binding', at, { surface });
      continue;
    }
    const blockId = own(row, 'blockId');
    const slot = own(row, 'slot');
    const field = own(row, 'field');
    const mode = own(row, 'mode');
    if (!named(blockId) || !named(slot) || !fieldPath(field) || !MODES.has(mode)) {
      report('invalid-binding', at, { surface });
      continue;
    }
    const key = JSON.stringify([blockId, slot]);
    if (targets.has(key)) report('duplicate-binding-target', at, { surface, blockId, slot, field });
    else targets.set(key, { blockId, slot, field, mode });
  }
  return targets;
}

/** @param {unknown} value @param {string} path @param {Report} report */
function readSurfaces(value, path, report) {
  /** @type {Map<Surface, ReturnType<typeof readBindings>>} */
  const surfaces = new Map();
  if (!record(value)) {
    report('missing-surfaces', path);
    return surfaces;
  }
  const keys = Object.getOwnPropertyNames(value).sort();
  for (const key of keys) {
    if (key !== 'mail' && !SURFACES.some((surface) => surface === key)) {
      report('unknown-surface', `${path}[${JSON.stringify(key)}]`);
    }
  }
  if (Object.getOwnPropertySymbols(value).length) report('unknown-surface', path);
  for (const surface of SURFACES) {
    const at = `${path}.${surface}`;
    const mail = surface === 'email' && keys.includes('mail');
    if (mail && keys.includes('email')) report('duplicate-surface', at, { surface });
    const list = rows(own(value, mail ? 'mail' : surface));
    if (!list) report('missing-or-invalid-surface', at, { surface });
    else surfaces.set(surface, readBindings(list, surface, at, report));
  }
  return surfaces;
}

/** @param {unknown} input @param {'stage1' | 'stage2'} path @param {Failure[]} failures */
function readGraph(input, path, failures) {
  const start = failures.length;
  /** @type {Report} */
  const report = (code, path, details) => { failures.push({ code, path, ...details }); };
  try {
    if (input == null) {
      report(path === 'stage1' ? 'missing-baseline' : 'missing-candidate', path);
      return;
    }
    if (!record(input)) {
      report('invalid-graph', path);
      return;
    }
    const fields = readFields(own(input, 'fields'), `${path}.fields`, report);
    const surfaces = readSurfaces(own(input, 'surfaces'), `${path}.surfaces`, report);
    if (failures.length === start) return { fields, surfaces };
  } catch {
    failures.length = start;
    report('invalid-graph', path);
  }
}

/** @param {ReturnType<typeof readGraph>} graph @param {string} stage @param {Report} report */
function checkGraph(graph, stage, report) {
  const used = new Set();
  for (const [surface, targets] of graph.surfaces) {
    const at = `${stage}.surfaces.${surface}`;
    for (const key of [...targets.keys()].sort()) {
      const { blockId, slot, field, mode } = targets.get(key);
      const details = { surface, blockId, slot, field };
      const declaration = graph.fields.get(field);
      if (!declaration) report('orphaned-binding', at, details);
      else {
        used.add(field);
        const expected = FIELD_MODES.get(declaration.type);
        if (mode !== expected) report('incompatible-slot', at, { ...details, expected, actual: mode });
      }
    }
  }
  const at = `${stage}.fields`;
  if (!graph.fields.size) report('empty-field-inventory', at);
  for (const field of [...graph.fields.keys()].sort()) {
    if (!used.has(field)) report('unbound-field', at, { field });
  }
}

/** @param {ReturnType<typeof readGraph>} before @param {ReturnType<typeof readGraph>} after @param {Report} report */
function compareGraphs(before, after, report) {
  const path = 'stage2.fields';
  for (const field of [...new Set([...before.fields.keys(), ...after.fields.keys()])].sort()) {
    const base = before.fields.get(field);
    const next = after.fields.get(field);
    if (!next) report('missing-field', path, { field });
    else if (!base) report('unexpected-field', path, { field });
    else {
      if (base.type !== next.type) report('retyped-field', path, { field, expected: base.type, actual: next.type });
      if (base.required !== next.required) {
        report('changed-required', path, { field, expected: base.required, actual: next.required });
      }
    }
  }
  for (const surface of SURFACES) {
    const at = `stage2.surfaces.${surface}`;
    const left = before.surfaces.get(surface);
    const right = after.surfaces.get(surface);
    for (const key of [...new Set([...left.keys(), ...right.keys()])].sort()) {
      const base = left.get(key);
      const next = right.get(key);
      const { blockId, slot, field } = base ?? next;
      const details = { surface, blockId, slot, field };
      if (!next) report('missing-binding', at, details);
      else if (!base) report('unexpected-binding', at, details);
      else {
        if (field !== next.field) report('retargeted-binding', at, { ...details, expected: field, actual: next.field });
        if (base.mode !== next.mode) {
          report('changed-slot-mode', at, { ...details, expected: base.mode, actual: next.mode });
        }
      }
    }
  }
}

/** @param {Failure[]} failures */
const verdict = (failures) => Object.freeze({
  status: /** @type {'pass' | 'fail'} */ (failures.length ? 'fail' : 'pass'),
  failures: Object.freeze(failures.map((issue) => Object.freeze(issue))),
});

/**
 * Compare Stage 1 and Stage 2 binding graphs in JSON form. Each graph supplies its bound field inventory and an
 * explicit list for each Tier-1 surface. A binding joins a doc-relative field path to a stable block ID and slot.
 * The slot's mode describes what it accepts. Omitted `required` defaults to false. Row order is immaterial.
 * @param {unknown} stage1 Stage 1 Graph.
 * @param {unknown} stage2 Stage 2 Graph.
 */
export function compareBindingGraphs(stage1, stage2) {
  /** @type {Failure[]} */
  const failures = [];
  /** @type {Report} */
  const report = (code, path, details) => { failures.push({ code, path, ...details }); };
  const before = readGraph(stage1, 'stage1', failures);
  const after = readGraph(stage2, 'stage2', failures);
  if (before) checkGraph(before, 'stage1', report);
  if (after) checkGraph(after, 'stage2', report);
  if (before && after) compareGraphs(before, after, report);
  return verdict(failures);
}

/** @param {unknown} evidence A record with own `stage1` and `stage2` Graph properties. */
export function checkBindingInvariants(evidence) {
  try {
    if (record(evidence)) return compareBindingGraphs(own(evidence, 'stage1'), own(evidence, 'stage2'));
  } catch { /* Unreadable evidence cannot clear the check. */ }
  return verdict([{ code: 'invalid-evidence', path: 'evidence' }]);
}

/** Count failures by code and canonical surface. @param {unknown} evidence */
export function summarizeBindingHealth(evidence) {
  const { status, failures } = checkBindingInvariants(evidence);
  const bySurface = { web: 0, email: 0, tui: 0 };
  const counts = new Map();
  for (const { code, surface } of failures) {
    counts.set(code, (counts.get(code) ?? 0) + 1);
    if (surface) bySurface[surface]++;
  }
  const byCode = Object.fromEntries([...counts.keys()].sort().map((code) => [code, counts.get(code)]));
  return Object.freeze({ status, failureCount: failures.length,
    bySurface: Object.freeze(bySurface), byCode: Object.freeze(byCode) });
}
