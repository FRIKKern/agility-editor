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

/** Copy the JSON data contract without invoking accessors or dropping hidden properties.
 * @param {unknown} value @param {string} path @param {(path: string, message: string) => never} invalid
 * @param {Set<unknown>} [ancestors] @returns {any}
 */
export function copyData(value, path, invalid, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  const list = Array.isArray(value);
  const plain = list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value);
  if (!plain || ancestors.has(value)) invalid(path, 'expected acyclic JSON data');
  const keys = Reflect.ownKeys(/** @type {object} */ (value));
  if (keys.some((key) => typeof key !== 'string')) invalid(path, 'expected string keys');
  if (list && keys.length !== value.length + 1) invalid(path, 'expected a dense list');
  const names = list ? Array.from({ length: value.length }, (_, index) => String(index)) : keys.sort();
  ancestors.add(value);
  const entries = names.map((key) => {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) invalid(path, 'expected enumerable data properties');
    return [key, copyData(entry.value, `${path}.${String(key)}`, invalid, ancestors)];
  });
  ancestors.delete(value);
  return list ? entries.map(([, item]) => item) : Object.fromEntries(entries);
}

/** @param {unknown} refs @returns {Finding[]} */
function validateRefs(refs) {
  const path = 'intent.boundFieldRefs';
  if (!Array.isArray(refs) || Object.getPrototypeOf(refs) !== Array.prototype ||
    Reflect.ownKeys(refs).length !== refs.length + 1)
    return [{ code: 'intent-refs', path, message: 'boundFieldRefs is a dense list of field paths' }];
  const seen = new Set();
  /** @type {Finding[]} */ const findings = [];
  for (let index = 0; index < refs.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(refs, index);
    const at = `${path}[${index}]`;
    const field = entry?.value;
    if (!entry?.enumerable || !fieldPath(field))
      findings.push({ code: 'intent-ref', path: at, message: 'each reference is a safe field path' });
    else if (seen.has(field))
      findings.push({ code: 'intent-ref-duplicate', path: at, message: 'a field path may occur only once' });
    seen.add(field);
  }
  return findings;
}

/** Validate explicit metadata without coercion or defaults. An omitted intent is valid for existing blocks.
 * @param {unknown} [intent] @returns {Finding[]}
 */
export function validateIntent(intent) {
  if (intent === undefined) return [];
  if (!isDataRecord(intent))
    return [{ code: 'intent-shape', path: 'intent', message: 'intent is a plain data record' }];
  /** @type {Finding[]} */ const findings = [];
  for (const key of Reflect.ownKeys(intent).map(String).sort()) {
    if (!fields.includes(key))
      findings.push({ code: 'intent-key', path: `intent.${key}`, message: 'unrecognized author-intent field' });
  }
  for (const key of fields) {
    const entry = Object.getOwnPropertyDescriptor(intent, key);
    if (!entry) continue;
    if (!entry.enumerable || !Object.hasOwn(entry, 'value')) {
      findings.push({ code: 'intent-data', path: `intent.${key}`, message: 'intent fields are enumerable data' });
    } else if (key === 'boundFieldRefs') {
      findings.push(...validateRefs(entry.value));
    } else {
      const [fits, message] = /** @type {[(value: unknown) => boolean, string]} */ (rules[key]);
      if (!fits(entry.value)) findings.push({ code: 'intent-value', path: `intent.${key}`, message });
    }
  }
  return findings;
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
 * @param {unknown} [intent] @param {readonly string[]} [requiredFieldRefs] @returns {AuthorIntent}
 */
export function normalizeIntent(intent, requiredFieldRefs = []) {
  const findings = validateIntent(intent);
  if (findings.length) throw new IntentError(findings);
  /** @type {AuthorIntent} */ const normalized = {};
  for (const key of fields) {
    const value = Object.getOwnPropertyDescriptor(intent ?? {}, key)?.value;
    if (value === undefined) continue;
    normalized[key] = key === 'boundFieldRefs' ? [...value].sort() : value === 0 ? 0 : value;
  }
  const missing = [...new Set(requiredFieldRefs)].sort().filter((field) => !normalized.boundFieldRefs?.includes(field));
  if (missing.length) throw new IntentError(missing.map((field) => ({
    code: 'intent-ref-missing', path: 'intent.boundFieldRefs', message: `missing required field reference ${field}`,
  })));
  return normalized;
}
