import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';
import { measureCellWidth } from '../ops/tui-chrome.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/binding.js').FieldBinding & {elementId: string, slot?: string}} Binding */
/** @typedef {import('../model/types.js').Block & {blocks?: readonly BudgetBlock[]}} BudgetBlock */
/** @typedef {{bindings: readonly Binding[], surfaces: {web: {payload: string, blocks: readonly BudgetBlock[]},
 * tui: {frames: Record<80 | 120, string>}, email?: {html: string}, mail?: {html: string}}}} Snapshot */
/** @typedef {Readonly<{surface: Surface | 'bindings', metric: string, path: string, actual: number,
 * limit: number}>} Measurement */
/** @typedef {{budgets?: Partial<Record<Surface | 'mail', Record<string, number>>>,
 * bindings?: Partial<typeof DEFAULT_BINDINGS>}} Options */

const SURFACES = /** @type {const} */ (['email', 'tui', 'web']);
const DEFAULTS = {
  email: { payloadBytes: 102 * 1024 }, tui: { rows80: 24, rows120: 40 },
  web: { payloadBytes: 256 * 1024, blockCount: 1024, nestingDepth: 16 },
};
const DEFAULT_BINDINGS = { elementsPerField: 32, fieldsPerElement: 6 };
const STRUCTURAL = new Set(['items', 'blocks', 'children', 'rows', 'cols', 'cells', 'headers', 'layout']);
const SLOTS = new Set(['action', 'badge', 'body', 'caption', 'media', 'title']);
const UTF8 = new TextEncoder();
const order = (a, b) => a < b ? -1 : Number(a > b);
const sortRows = (a, b) => order(a.surface, b.surface) || order(a.metric, b.metric) || order(a.path, b.path);
const pointer = (/** @type {string} */ value) => value.replaceAll('~', '~0').replaceAll('/', '~1');

/** @returns {never} */
function invalid(path, message) { throw new TypeError(`${path}: ${message}`); }

function record(value, path) {
  if (Array.isArray(value) || !isDataRecord(value)) invalid(path, 'expected a plain record');
  return value;
}

/** @returns {unknown} */
function own(value, key, path) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (!entry) return undefined;
  if (!entry.enumerable || !Object.hasOwn(entry, 'value')) invalid(`${path}/${key}`, 'expected own data');
  return entry.value;
}

function dense(value, path) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    invalid(path, 'expected standard array');
  const length = Object.getOwnPropertyDescriptor(value, 'length').value;
  // Check endpoints before enumerating keys.
  if (length && (!Object.hasOwn(value, 0) || !Object.hasOwn(value, length - 1))) invalid(path, 'sparse array');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length' || keys.some((key, i) => key !== String(i)))
    invalid(path, 'expected a dense array');
  return keys.map((key) => own(value, key, path));
}

function text(value, path) {
  if (typeof value !== 'string') invalid(path, 'expected a string');
  return value;
}

function count(value, path, ceiling = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > ceiling)
    throw new RangeError(`${path}: expected an integer from 0 to ${ceiling}`);
  return value === 0 ? 0 : value;
}

function entries(value, path, keys = undefined) {
  const input = record(value, path);
  return Reflect.ownKeys(input).map((key) => {
    if (typeof key !== 'string' || (keys && !keys.includes(key))) invalid(path, 'unexpected key');
    return /** @type {const} */ ([key, own(input, key, path)]);
  });
}

function surfaceMap(value, path) {
  const result = new Map();
  for (const [key, data] of entries(value, path)) {
    const id = normalizeSurfaceId(key);
    if (result.has(id)) invalid(path, 'conflicting mail and email keys');
    result.set(id, record(data, `${path}/${id}`));
  }
  return result;
}

function limits(value, path, defaults, ceiling = Number.MAX_SAFE_INTEGER) {
  const result = { ...defaults };
  if (value !== undefined) for (const [key, limit] of entries(value, path, Object.keys(defaults))) {
    result[key] = count(limit, `${path}/${key}`, ceiling);
  }
  return result;
}

function blockMetrics(input) {
  const path = 'web.blocks', seen = new Map();
  const list = (value, owner = null) => ({ nodes: dense(value, path), index: 0, owner, blocks: 0, depth: 0 });
  const stack = [list(input)];
  while (true) {
    const frame = stack.at(-1);
    if (frame.index === frame.nodes.length) {
      stack.pop();
      if (!frame.owner) return { blockCount: frame.blocks, nestingDepth: frame.depth };
      seen.set(frame.owner, frame);
      continue;
    }
    const block = record(frame.nodes[frame.index], path), stats = seen.get(block);
    if (stats === null) invalid(path, 'cyclic block tree');
    const children = stats ? undefined : own(block, 'blocks', path);
    if (children !== undefined) {
      seen.set(block, null);
      stack.push(list(children, block));
      continue;
    }
    frame.index++;
    frame.blocks = count(frame.blocks + 1 + (stats?.blocks ?? 0), path);
    frame.depth = Math.max(frame.depth, 1 + (stats?.depth ?? 0));
  }
}

/** @returns {Measurement} */
const row = (surface, metric, path, actual, limit) => Object.freeze({ surface, metric, path, actual, limit });

/** @param {Surface} id */
function measureSurface(id, value, budget) {
  const path = `/surfaces/${id}`, input = record(value, path);
  const measure = (metric, key, actual, limit = budget[metric]) => row(id, metric, `${path}/${key}`, actual, limit);
  if (id === 'tui') {
    const frames = new Map(entries(own(input, 'frames', path), `${path}/frames`, ['80', '120']));
    return [80, 120].flatMap((width) => {
      const key = `frames/${width}`, frame = text(frames.get(String(width)), `${path}/${key}`);
      const lines = frame ? frame.replace(/(?:\r\n|[\r\n])$/, '').split(/\r\n|[\r\n]/u) : [];
      let cells = 0;
      for (const line of lines) {
        if (/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(line)) invalid(`${path}/${key}`, 'unexpected control');
        cells = Math.max(cells, measureCellWidth(line));
      }
      return [measure(`columns${width}`, key, cells, width), measure(`rows${width}`, key, lines.length)];
    });
  }
  const key = id === 'email' ? 'html' : 'payload';
  const bytes = UTF8.encode(text(own(input, key, path), `${path}/${key}`)).length;
  const rows = [measure('payloadBytes', key, bytes)];
  if (id === 'web') for (const [metric, actual] of Object.entries(blockMetrics(own(input, 'blocks', path)))) {
    rows.push(measure(metric, 'blocks', actual));
  }
  return rows;
}

function measureBindings(value, budget) {
  const path = '/bindings', fields = new Map(), elements = new Map(), slots = new Set(), rows = [];
  const add = (map, from, to) => { if (!map.has(from)) map.set(from, new Set()); map.get(from).add(to); };
  dense(value, path).forEach((input, i) => {
    const at = `${path}/${i}`, binding = record(input, at);
    const element = own(binding, 'elementId', at);
    const field = own(binding, 'field', at), slot = own(binding, 'slot', at);
    if (typeof element !== 'string' || !element || element.trim() !== element || !fieldPath(field)) {
      invalid(at, 'invalid element ID or field path');
    }
    const target = slot === undefined ? '' : text(slot, `${at}/slot`);
    const key = `${path}/slots/${pointer(element)}/${target}`;
    if (slots.has(key)) invalid(at, 'duplicate binding slot');
    slots.add(key);
    if (STRUCTURAL.has(target)) { rows.push(row('bindings', 'structuralSlot', key, 1, 0)); return; }
    if (slot !== undefined && !SLOTS.has(target)) invalid(`${at}/slot`, 'unknown binding slot');
    add(fields, field, element);
    add(elements, element, field);
  });
  for (const [kind, metric, values] of /** @type {const} */ ([
    ['fields', 'elementsPerField', fields], ['elements', 'fieldsPerElement', elements],
  ])) for (const [key, targets] of values) {
    rows.push(row('bindings', metric, `${path}/${kind}/${pointer(key)}`, targets.size, budget[metric]));
  }
  return Object.freeze(rows.sort(sortRows));
}

/** @param {Snapshot} docState @param {Options} [options] */
export function evaluateTelemetryBudget(docState, options = {}) {
  const input = record(docState, 'snapshot'), settings = record(options, 'options');
  const surfaces = surfaceMap(own(input, 'surfaces', ''), '/surfaces');
  const overrides = own(settings, 'budgets', 'options');
  const budgets = overrides === undefined ? new Map() : surfaceMap(overrides, '/options/budgets');
  const measurements = SURFACES.map((id) => {
    const cap = id === 'email' ? DEFAULTS.email.payloadBytes : undefined;
    const budget = limits(budgets.get(id), `/options/budgets/${id}`, DEFAULTS[id], cap);
    return /** @type {const} */ ([id, Object.freeze(measureSurface(id, surfaces.get(id), budget).sort(sortRows))]);
  });
  const bindingLimits = limits(own(settings, 'bindings', 'options'), '/options/bindings', DEFAULT_BINDINGS);
  const bindings = measureBindings(own(input, 'bindings', ''), bindingLimits);
  const breaches = Object.freeze([...bindings, ...measurements.flatMap(([, rows]) => rows)]
    .filter(({ actual, limit }) => actual > limit).sort(sortRows));
  return Object.freeze({ ok: breaches.length === 0, surfaces: Object.freeze(Object.fromEntries(measurements)),
    bindings, breaches });
}

/** @param {readonly Measurement[]} before @param {readonly Measurement[]} after */
function differences(before, after) {
  const index = (rows) => new Map(rows.map((item) => [`${item.metric}:${item.path}`, item]));
  const left = index(before), right = index(after);
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  const metrics = Object.freeze(keys.map((key) => {
    const prior = left.get(key), next = right.get(key), { metric, path, limit } = next ?? prior;
    const before = prior?.actual ?? 0, after = next?.actual ?? 0;
    return Object.freeze({ metric, path, before, after, limit, delta: after - before,
      regression: after > limit && after > before });
  }));
  return Object.freeze({ metrics, regression: metrics.some(({ regression }) => regression) });
}

/** Growth beyond a limit is a regression.
 * @param {Snapshot} before @param {Snapshot} after @param {Options} [options] */
export function compareBudgetSnapshots(before, after, options) {
  const left = evaluateTelemetryBudget(before, options), right = evaluateTelemetryBudget(after, options);
  const surfaces = Object.freeze(SURFACES.map((surface) => Object.freeze({ surface,
    ...differences(left.surfaces[surface], right.surfaces[surface]) })));
  const bindings = differences(left.bindings, right.bindings);
  return Object.freeze({ surfaces, bindings, regression: bindings.regression || surfaces.some((s) => s.regression) });
}

/** @param {{breaches: readonly Measurement[]}} verdict */
export function summarizeBudgetBreaches(verdict) {
  const input = record(verdict, 'verdict');
  const breaches = Object.freeze(dense(own(input, 'breaches', 'verdict'), 'verdict/breaches').map((value, i) => {
    const at = `verdict/breaches/${i}`, finding = record(value, at);
    const scope = own(finding, 'surface', at), surface = scope === 'bindings' ? scope : normalizeSurfaceId(scope);
    const actual = count(own(finding, 'actual', at), at), limit = count(own(finding, 'limit', at), at);
    if (actual <= limit) invalid(at, 'actual must exceed limit');
    return row(surface, text(own(finding, 'metric', at), `${at}/metric`),
      text(own(finding, 'path', at), `${at}/path`), actual, limit);
  }).sort((a, b) => sortRows(a, b) || a.limit - b.limit || a.actual - b.actual));
  const lines = breaches.map(({ surface, metric, path, actual, limit }) =>
    `${surface} ${metric} ${path} ${actual}/${limit}`.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' '));
  return Object.freeze({ breaches, text: lines.join('\n') || 'All budgets passed' });
}
