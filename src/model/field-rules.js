import { acceptsFieldValue, fieldPath, isFieldType } from './binding.js';
import { normalizeFieldValue } from './field-presets.js';
import { isPureRecord as pure, isRecord, itemAt, oneCall, ownValue as own, put, readList, readRecord as rec }
  from './field-rules-read.js';

/** @typedef {'web' | 'email' | 'tui'} FieldSurface */
/** @typedef {'blocking' | 'warning'} Severity */
/** @typedef {import('./types.js').Finding & { surface: FieldSurface, severity: Severity }} FieldDiagnostic */
/** @typedef {'required' | keyof FieldConstraints} Rule */
/** @typedef {Partial<Record<FieldSurface, Partial<Record<Rule, Severity>>>>} SurfaceSeverity */
/** @typedef {Partial<{ minLength: number, maxLength: number, prefix: string, charset: string,
 *   format: 'url'|'email', min: number, max: number, step: number, altRequired: boolean,
 *   enum: readonly (string|number|boolean)[], minAspectRatio: number, maxAspectRatio: number }>}
 *   FieldConstraints */
/** @typedef {(rule: Rule, message: string, suffix?: string) => void} ReportRule */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const UNSAFE_URL_TEXT = /[\s\\\p{Cc}\p{Cf}\p{Cs}]|%(?![\da-fA-F]{2})|%(?:[01][\da-fA-F]|7[fF])/u;
const text = (v) => typeof v === 'string';
const nonempty = (v) => text(v) && v.length > 0;
const nonblank = (v) => text(v) && v.trim().length > 0;
const whole = (v) => Number.isSafeInteger(v) && v >= 0;
const positive = (v) => Number.isFinite(v) && v > 0;
const bool = (v) => typeof v === 'boolean';

/** @param {'url' | 'email'} format @param {string} value */
const fitsFormat = (format, value) => !(format === 'url' ? UNSAFE_URL_TEXT : /[\s\p{Cc}\p{Cf}]/u).test(value)
  && normalizeFieldValue(format, value).ok;

/** @param {unknown} value */
function safeLink(value) {
  if (typeof value !== 'string' || UNSAFE_URL_TEXT.test(value)) return false;
  if (/^(?:\/(?!\/)|[?#]|\.\.?\/)/.test(value)) return true;
  if (/^mailto:/i.test(value))
    return !/[?#%]/.test(value.slice(7)) && fitsFormat('email', value.slice(7));
  return /^tel:/i.test(value) ? /^tel:\+?[0-9]+(?:[.-][0-9]+)*$/i.test(value) : fitsFormat('url', value);
}

function validEnum(type, choices) {
  const list = readList(choices);
  if (!list || !list.length) return false;
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const value = itemAt(list, i);
    if (seen.has(value)) return false;
    if (!(type === 'url' ? safeLink(value) : acceptsFieldValue(type, value))) return false;
    seen.add(value);
  }
  return true;
}

const TEXT_RULES = { minLength: whole, maxLength: whole, prefix: nonempty, charset: nonempty,
  format: (v) => v === 'url' || v === 'email' };
const NUMBER_RULES = { min: Number.isFinite, max: Number.isFinite, step: positive };
const MEDIA_RULES = { altRequired: bool, minAspectRatio: positive, maxAspectRatio: positive };
const RULES_BY_TYPE = { string: TEXT_RULES, text: TEXT_RULES, url: TEXT_RULES,
  number: NUMBER_RULES, image: MEDIA_RULES };
const ENUM_TYPES = new Set(['string', 'text', 'url', 'number', 'boolean']);
const RULE_NAMES = new Set(['required', 'enum', ...Object.keys({ ...TEXT_RULES, ...NUMBER_RULES, ...MEDIA_RULES })]);

/** @param {Record<string, unknown>} data @param {string} key @param {number} fallback */
const num = (data, key, fallback) => Object.hasOwn(data, key) ? /** @type {number} */ (data[key]) : fallback;

/** @param {string} type @param {unknown} rules */
function validConstraints(type, rules) {
  if (!pure(rules)) return false;
  const data = rec(rules);
  const validators = Object.hasOwn(RULES_BY_TYPE, type) ? RULES_BY_TYPE[type] : { __proto__: null };
  for (const rule of Object.keys(data)) {
    const value = data[rule];
    if (rule === 'enum' && ENUM_TYPES.has(type)) { if (!validEnum(type, value)) return false; }
    else if (!Object.hasOwn(validators, rule) || !validators[rule](value)) return false;
  }
  return !(type === 'url' && data.format === 'email')
    && num(data, 'min', -Infinity) <= num(data, 'max', Infinity)
    && num(data, 'minLength', 0) <= num(data, 'maxLength', Infinity)
    && num(data, 'minAspectRatio', 0) <= num(data, 'maxAspectRatio', Infinity);
}

/** @param {unknown} policy */
function validSeverity(policy) {
  if (!pure(policy)) return false;
  const surfaces = rec(policy);
  for (const surface of Object.keys(surfaces)) {
    if (!SURFACES.some((name) => name === surface) || !pure(surfaces[surface])) return false;
    const entries = rec(surfaces[surface]);
    for (const rule of Object.keys(entries)) {
      const s = entries[rule];
      if (!RULE_NAMES.has(rule) || (s !== 'blocking' && s !== 'warning')) return false;
    }
  }
  return true;
}

/** @param {string} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkText(value, { minLength, maxLength, prefix, charset, format }, report) {
  if (minLength !== undefined || maxLength !== undefined) {
    const limit = maxLength === undefined ? minLength : maxLength + 1;
    let count = 0;
    if (limit > 0) for (const _ of GRAPHEMES.segment(value)) if (++count >= limit) break;
    if (minLength !== undefined && count < minLength) report('minLength', `Use at least ${minLength} graphemes.`);
    if (maxLength !== undefined && count > maxLength) report('maxLength', `Use at most ${maxLength} graphemes.`);
  }
  if (prefix !== undefined && !value.startsWith(prefix)) report('prefix', 'Use the declared prefix.');
  if (charset !== undefined) {
    const allowed = new Set(charset);
    for (const c of value) if (!allowed.has(c)) { report('charset', 'Use only the allowed characters.'); break; }
  }
  if (format !== undefined && !fitsFormat(format, value))
    report('format', format === 'email' ? 'Use an email address with a qualified domain.' : 'Use an HTTP(S) URL.');
}

/** @param {number} value @returns {[bigint, number]} */
function decimalParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  return [BigInt(integer + fraction), Number(exponent) - fraction.length];
}

/** Align the numbers by their shortest decimal spellings before testing divisibility. */
function onStep(value, base, step) {
  const parts = [value, base, step].map(decimalParts);
  const scale = Math.min(...parts.map(([, e]) => e));
  const [integer, origin, increment] = parts.map(([n, e]) => n * 10n ** BigInt(e - scale));
  return (integer - origin) % increment === 0n;
}

/** @param {number} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkNumber(value, { min, max, step }, report) {
  if (min !== undefined && value < min) report('min', `Use a number of at least ${min}.`);
  if (max !== undefined && value > max) report('max', `Use a number of at most ${max}.`);
  if (step !== undefined && !onStep(value, min ?? 0, step))
    report('step', `Use increments of ${step} from ${min ?? 0}.`);
}

/** @param {unknown} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkMedia(value, { altRequired, minAspectRatio, maxAspectRatio }, report) {
  if (altRequired && !nonblank(own(value, 'alt'))) report('altRequired', 'Add alternative text.', '.alt');
  if (minAspectRatio === undefined && maxAspectRatio === undefined) return;
  const w = /** @type {number} */ (own(value, 'width')), h = /** @type {number} */ (own(value, 'height'));
  let aspect = /** @type {number} */ (own(value, 'aspectRatio'));
  if (w !== undefined || h !== undefined) aspect = positive(w) && positive(h) ? w / h : NaN;
  const path = '.aspectRatio';
  if (minAspectRatio !== undefined && (!positive(aspect) || aspect < minAspectRatio))
    report('minAspectRatio', `Use a ratio of at least ${minAspectRatio}.`, path);
  if (maxAspectRatio !== undefined && (!positive(aspect) || aspect > maxAspectRatio))
    report('maxAspectRatio', `Use a ratio of at most ${maxAspectRatio}.`, path);
}

/** @param {FieldConstraints} constraints @param {ReportRule} report */
function checkValue(type, constraints, value, report) {
  if (typeof value === 'string') checkText(value, constraints, report);
  if (typeof value === 'number') checkNumber(value, constraints, report);
  if (type === 'image') checkMedia(value, constraints, report);
  const choices = constraints.enum;
  if (choices !== undefined && !choices.some((choice) => choice === value))
    report('enum', 'Choose one of the declared values.');
}

/** Findings follow field, rule, then web/email/tui order. URL fields also accept local, mailto and tel
 * links. Every object is read once, as own data, with built-ins taken at load: a hostile or revoked proxy
 * becomes a schema or value finding, never a thrown error.
 * @param {unknown} schema @param {unknown} values @returns {FieldDiagnostic[]} */
export const validateFieldRules = (schema, values) => oneCall(() => run(schema, values));

/** @param {unknown} schema @param {unknown} values */
function run(schema, values) {
  /** @type {FieldDiagnostic[]} */ const findings = [];
  /** @param {string} code @param {string} path @param {string} message
   * @param {SurfaceSeverity | undefined} [policy] @param {Rule} [rule] */
  function add(code, path, message, policy, rule) {
    for (const surface of SURFACES) {
      const seen = rule === undefined ? undefined : own(own(policy, surface), rule);
      const severity = seen === 'blocking' || seen === 'warning' ? seen : 'blocking';
      put(findings, findings.length, { code, path, message, surface, severity });
    }
  }
  const fieldsList = readList(own(schema, 'fields'));
  if (!isRecord(schema) || !fieldPath(own(schema, 'type')) || !fieldsList)
    return add('field-schema', 'schema', 'Supply a schema type and field list.'), findings;
  if (!isRecord(values))
    return add('field-values', 'values', 'Supply a record of stored field values.'), findings;
  const seen = new Set();
  for (let index = 0; index < fieldsList.length; index++) {
    const field = itemAt(fieldsList, index), path = `schema.fields[${index}]`;
    const name = own(field, 'name'), type = own(field, 'type'), parts = fieldPath(name);
    const required = own(field, 'required');
    const constraints = own(field, 'constraints'), policy = own(field, 'severity');
    const fieldOwn = rec(field);
    const hasRequired = Object.hasOwn(fieldOwn, 'required');
    if (!isRecord(field) || !parts || !isFieldType(type) || !text(own(field, 'title'))
      || (hasRequired && !bool(required))) {
      add('field-schema', path, 'Use a safe path, type, title and optional required flag.');
      continue;
    }
    if (seen.has(name)) { add('field-duplicate', `${path}.name`, 'Declare this field path once.'); continue; }
    seen.add(name);
    const rulesOk = !Object.hasOwn(fieldOwn, 'constraints') || validConstraints(type, constraints);
    const sevOk = !Object.hasOwn(fieldOwn, 'severity') || validSeverity(policy);
    if (!rulesOk) add('field-constraints', `${path}.constraints`, 'Use valid constraints for this field type.');
    if (!sevOk) add('field-severity', `${path}.severity`, 'Use supported surfaces and severities.');
    if (!rulesOk || !sevOk) continue;

    let record = /** @type {unknown} */ (values);
    for (let i = 0; i < parts.length && record !== undefined; i++) record = own(record, parts[i]);
    const value = record, at = `values.${name}`;
    /** @type {ReportRule} */
    const report = (rule, message, suffix = '') => add('field-'
      + rule.replace(/[A-Z]/g, (l) => '-' + l.toLowerCase()), at + suffix, message, policy, rule);
    if (value == null) {
      if (required) report('required', 'Supply a value for this field.');
    } else if (!(type === 'url' ? text(value) : acceptsFieldValue(type, value))) {
      add('field-value', at, 'Use the declared field type.');
    } else if (type === 'url' && !safeLink(value)) {
      add('field-url', at, 'Supply a safe link target.');
    } else if (required && (type === 'string' || type === 'text') && !nonblank(value)) {
      report('required', 'Supply a value for this field.');
    } else checkValue(type, /** @type {FieldConstraints} */ ({ __proto__: null, ...rec(constraints) }),
      value, report);
  }
  return findings;
}
