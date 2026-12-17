import { fieldPath } from './binding.js';

/** @typedef {import('./types.js').Finding} Finding */
/**
 * @typedef {{
 *   priority?: number, readingGroup?: string, keepTogether?: boolean, fallbackKind?: string,
 *   boundFieldRefs?: string[], role?: string, emphasis?: string
 * }} AuthorIntent
 */

const token = (value) => typeof value === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value);
const group = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;
const rules = {
  priority: [(value) => Number.isSafeInteger(value) && value >= 0, 'priority is a nonnegative safe integer'],
  readingGroup: [group, 'readingGroup is a nonempty string without surrounding whitespace'],
  keepTogether: [(value) => typeof value === 'boolean', 'keepTogether is a boolean'],
  fallbackKind: [token, 'fallbackKind is a lowercase token'],
  role: [token, 'role is a lowercase token'],
  emphasis: [token, 'emphasis is a lowercase token'],
};
const fields = ['priority', 'readingGroup', 'keepTogether', 'fallbackKind', 'boundFieldRefs', 'role', 'emphasis'];

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isDataRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** One reflective read of a value that may be a proxy. A trap may throw anything: a revoked proxy, on which
 * `instanceof` throws, or a forged error whose reads throw. That value is never passed on or touched; a fresh
 * TypeError takes its place, so a caller's catch can tell its own refusals apart. @template T @param {() => T} get
 * @returns {T} */
function read(get) {
  try {
    return get();
  } catch {
    throw new TypeError('cannot be read as JSON data');
  }
}

/** Copy the JSON data contract without invoking accessors or dropping hidden properties. It throws what `invalid`
 * throws, or a fresh TypeError for a value a proxy trap makes unreadable, never what the trap threw.
 * @param {unknown} value @param {string} path @param {(path: string, message: string) => never} invalid
 * @param {Set<unknown>} [ancestors] @returns {any}
 */
export function copyData(value, path, invalid, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  const list = read(() => Array.isArray(value));
  const plain = read(() => list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value));
  if (!plain || ancestors.has(value)) invalid(path, 'expected acyclic JSON data');
  const keys = read(() => Reflect.ownKeys(/** @type {object} */ (value)));
  if (keys.some((key) => typeof key !== 'string')) invalid(path, 'expected string keys');
  const length = list ? read(() => /** @type {unknown[]} */ (value).length) : 0;
  // The length is checked before any arithmetic: a proxy's length may be an object whose coercion throws.
  if (list && (!Number.isSafeInteger(length) || keys.length !== length + 1)) invalid(path, 'expected a dense list');
  const names = list ? Array.from({ length }, (_, index) => String(index)) : keys.sort();
  ancestors.add(value);
  const entries = names.map((key) => {
    const entry = read(() => Object.getOwnPropertyDescriptor(value, key));
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) invalid(path, 'expected enumerable data properties');
    return [key, copyData(entry.value, `${path}.${String(key)}`, invalid, ancestors)];
  });
  ancestors.delete(value);
  return list ? entries.map(([, item]) => item) : Object.fromEntries(entries);
}

/** One reflective read of a value that may be a proxy, or `fallback` if a trap throws. What it threw is never touched.
 * @template T, F @param {() => T} get @param {F} fallback @returns {T | F} */
function attempt(get, fallback) {
  try {
    return get();
  } catch {
    return fallback;
  }
}

/** Read the references once, each by its descriptor, so what is checked is what is kept.
 * @param {unknown} refs @returns {{ findings: Finding[], refs: string[] }} */
function readRefs(refs) {
  const path = 'intent.boundFieldRefs';
  const keys = attempt(() => Array.isArray(refs) && Object.getPrototypeOf(refs) === Array.prototype
    ? Reflect.ownKeys(refs) : null, null);
  const length = attempt(() => keys ? /** @type {unknown[]} */ (refs).length : NaN, NaN);
  // The length is checked before any arithmetic: a proxy's length may be an object whose coercion throws.
  if (!keys || !Number.isSafeInteger(length) || keys.length !== length + 1) {
    return { findings: [{ code: 'intent-refs', path, message: 'boundFieldRefs is a dense list of field paths' }],
      refs: [] };
  }
  /** @type {Set<string>} */ const seen = new Set();
  /** @type {Finding[]} */ const findings = [];
  for (let index = 0; index < length; index++) {
    const entry = attempt(() => Object.getOwnPropertyDescriptor(refs, index), undefined);
    const at = `${path}[${index}]`;
    // An accessor's descriptor holds no own `value`: reading one would reach Object.prototype.
    const field = entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
    if (!entry?.enumerable || !fieldPath(field))
      findings.push({ code: 'intent-ref', path: at, message: 'each reference is a safe field path' });
    else if (seen.has(field))
      findings.push({ code: 'intent-ref-duplicate', path: at, message: 'a field path may occur only once' });
    else seen.add(field);
  }
  return { findings, refs: [...seen] };
}

/** Read an intent once: its findings, and the values they were found on. A proxy trap that throws is a finding.
 * @param {unknown} intent @returns {{ findings: Finding[], values: Record<string, any> }} */
function inspect(intent) {
  // No prototype: a key the intent does not hold reads as undefined, never as one Object.prototype was given.
  /** @type {Record<string, any>} */ const values = Object.create(null);
  if (intent === undefined) return { findings: [], values };
  const keys = attempt(() => isDataRecord(intent) ? Reflect.ownKeys(intent) : null, null);
  const shape = { code: 'intent-shape', path: 'intent', message: 'intent is a plain data record' };
  if (!keys) return { findings: [shape], values };
  /** @type {Finding[]} */ const findings = [];
  for (const key of keys.map(String).sort()) {
    if (!fields.includes(key))
      findings.push({ code: 'intent-key', path: `intent.${key}`, message: 'unrecognized author-intent field' });
  }
  for (const key of fields) {
    // Null, which a descriptor read never returns, stands for one a trap made unreadable.
    const entry = attempt(() => Object.getOwnPropertyDescriptor(intent, key), null);
    if (entry === undefined) continue;
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) {
      findings.push({ code: 'intent-data', path: `intent.${key}`, message: 'intent fields are enumerable data' });
    } else if (key === 'boundFieldRefs') {
      const read = readRefs(entry.value);
      // One push at a time: spreading a huge list of findings into one call overflows the stack.
      for (const finding of read.findings) findings.push(finding);
      values[key] = read.refs;
    } else {
      const [fits, message] = /** @type {[(value: unknown) => boolean, string]} */ (rules[key]);
      if (!fits(entry.value)) findings.push({ code: 'intent-value', path: `intent.${key}`, message });
      values[key] = entry.value;
    }
  }
  return { findings, values };
}

/** Validate explicit metadata without coercion or defaults. An omitted intent is valid for existing blocks. Never
 * throws: a proxy whose trap throws is a finding.
 * @param {unknown} [intent] @returns {Finding[]}
 */
export function validateIntent(intent) {
  return inspect(intent).findings;
}

export class IntentError extends Error {
  /** @param {Finding[]} findings */
  constructor(findings) {
    super(`${findings[0].path}: ${findings[0].message}`);
    this.name = 'IntentError';
    this.findings = findings;
  }
}

/** Make a detached copy with stable property and reference order. Check any required bindings against the copy.
 * Throws only an IntentError, for either argument.
 * @param {unknown} [intent] @param {readonly string[]} [requiredFieldRefs] @returns {AuthorIntent}
 */
export function normalizeIntent(intent, requiredFieldRefs = []) {
  // The copy is built from the one read that was checked: a proxy may answer a second read differently.
  const { findings, values } = inspect(intent);
  if (findings.length) throw new IntentError(findings);
  /** @type {AuthorIntent} */ const normalized = {};
  for (const key of fields) {
    const value = values[key];
    if (value === undefined) continue;
    normalized[key] = key === 'boundFieldRefs' ? value.sort() : value === 0 ? 0 : value;
  }
  const required = attempt(() => [...requiredFieldRefs], null);
  if (!required?.every((field) => fieldPath(field))) throw new IntentError([{ code: 'intent-ref-required',
    path: 'requiredFieldRefs', message: 'required field references are a list of safe field paths' }]);
  const bound = /** @type {string[]} */ (values.boundFieldRefs ?? []);
  const missing = [...new Set(required)].sort().filter((field) => !bound.includes(field));
  if (missing.length) throw new IntentError(missing.map((field) => ({
    code: 'intent-ref-missing', path: 'intent.boundFieldRefs', message: `missing required field reference ${field}`,
  })));
  return normalized;
}
