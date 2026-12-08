import { acceptsFieldValue, fieldPath, isFieldType } from './binding.js';
import { normalizeFieldValue } from './field-presets.js';
import { isDataRecord } from './intent.js';

/** @typedef {'web' | 'email' | 'tui'} FieldSurface */
/** @typedef {'blocking' | 'warning'} Severity */
/** @typedef {import('./types.js').Finding & { surface: FieldSurface, severity: Severity }} FieldDiagnostic */
/** @typedef {'required' | keyof FieldConstraints} Rule */
/** @typedef {Partial<Record<FieldSurface, Partial<Record<Rule, Severity>>>>} SurfaceSeverity */
/** @typedef {{
 *   minLength?: number, maxLength?: number, prefix?: string, charset?: string, format?: 'url' | 'email',
 *   min?: number, max?: number, step?: number, enum?: readonly (string | number | boolean)[],
 *   altRequired?: boolean, minAspectRatio?: number, maxAspectRatio?: number
 * }} FieldConstraints */
/** @typedef {(rule: Rule, message: string, suffix?: string) => void} ReportRule */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const UNSAFE_URL_TEXT = /[\s\\\p{Cc}\p{Cf}\p{Cs}]|%(?![\da-fA-F]{2})|%(?:[01][\da-fA-F]|7[fF])/u;
const text = (value) => typeof value === 'string';
const nonempty = (value) => text(value) && value.length > 0;
const nonblank = (value) => text(value) && value.trim().length > 0;
const whole = (value) => Number.isSafeInteger(value) && value >= 0;
const positive = (value) => Number.isFinite(value) && value > 0;
const bool = (value) => typeof value === 'boolean';
const own = (record, key) => {
  const slot = Object.getOwnPropertyDescriptor(record ?? {}, key);
  return slot?.enumerable ? slot.value : undefined;
};
const dense = (list) => Array.isArray(list) && Reflect.ownKeys(list).length === list.length + 1;

/** @param {'url' | 'email'} format @param {string} value */
function fitsFormat(format, value) {
  const unsafe = format === 'url' ? UNSAFE_URL_TEXT : /[\s\p{Cc}\p{Cf}]/u;
  return !unsafe.test(value) && normalizeFieldValue(format, value).ok;
}

/** @param {unknown} value */
function safeLink(value) {
  if (typeof value !== 'string' || UNSAFE_URL_TEXT.test(value)) return false;
  if (/^(?:\/(?!\/)|[?#]|\.\.?\/)/.test(value)) return true;
  if (/^mailto:/i.test(value)) {
    const mailbox = value.slice(7);
    return !/[?#%]/.test(mailbox) && fitsFormat('email', mailbox);
  }
  if (/^tel:/i.test(value)) return /^tel:\+?[0-9]+(?:[.-][0-9]+)*$/i.test(value);
  return fitsFormat('url', value);
}

function validEnum(type, choices) {
  if (!dense(choices) || !choices.length || Object.getPrototypeOf(choices) !== Array.prototype) return false;
  const seen = new Set();
  for (let i = 0; i < choices.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(choices, i);
    if (!slot?.enumerable || seen.has(slot.value)) return false;
    if (!(type === 'url' ? safeLink(slot.value) : acceptsFieldValue(type, slot.value))) return false;
    seen.add(slot.value);
  }
  return true;
}

const TEXT_RULES = {
  minLength: whole, maxLength: whole, prefix: nonempty, charset: nonempty,
  format: (value) => value === 'url' || value === 'email',
};
const NUMBER_RULES = { min: Number.isFinite, max: Number.isFinite, step: positive };
const MEDIA_RULES = { altRequired: bool, minAspectRatio: positive, maxAspectRatio: positive };
const RULES_BY_TYPE = {
  string: TEXT_RULES, text: TEXT_RULES, url: TEXT_RULES, number: NUMBER_RULES, image: MEDIA_RULES,
};
const ENUM_TYPES = new Set(['string', 'text', 'url', 'number', 'boolean']);
const RULE_NAMES = new Set(['required', 'enum', ...Object.keys({ ...TEXT_RULES, ...NUMBER_RULES, ...MEDIA_RULES })]);

/** @param {string} type @param {unknown} rules */
function validConstraints(type, rules) {
  if (!isDataRecord(rules)) return false;
  const validators = RULES_BY_TYPE[type] ?? {};
  for (const rule of Reflect.ownKeys(rules)) {
    const slot = Object.getOwnPropertyDescriptor(rules, rule);
    if (!slot.enumerable || !Object.hasOwn(slot, 'value')) return false;
    if (rule === 'enum' && ENUM_TYPES.has(type)) {
      if (!validEnum(type, slot.value)) return false;
    } else if (!Object.hasOwn(validators, rule) || !validators[rule](slot.value)) return false;
  }
  return !(type === 'url' && own(rules, 'format') === 'email')
    && (own(rules, 'min') ?? -Infinity) <= (own(rules, 'max') ?? Infinity)
    && (own(rules, 'minLength') ?? 0) <= (own(rules, 'maxLength') ?? Infinity)
    && (own(rules, 'minAspectRatio') ?? 0) <= (own(rules, 'maxAspectRatio') ?? Infinity);
}

/** @param {unknown} policy */
function validSeverity(policy) {
  if (!isDataRecord(policy)) return false;
  return Reflect.ownKeys(policy).every((surface) => {
    if (!SURFACES.some((name) => name === surface)) return false;
    const rules = own(policy, surface);
    return isDataRecord(rules) && Reflect.ownKeys(rules).every((rule) => {
      const severity = own(rules, rule);
      return typeof rule === 'string' && RULE_NAMES.has(rule) && (severity === 'blocking' || severity === 'warning');
    });
  });
}

/** @param {string} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkText(value, { minLength, maxLength, prefix, charset, format }, report) {
  if (minLength !== undefined || maxLength !== undefined) {
    const limit = maxLength === undefined ? minLength : maxLength + 1;
    let count = 0;
    if (limit > 0) {
      for (const _ of GRAPHEMES.segment(value)) if (++count >= limit) break;
    }
    if (minLength !== undefined && count < minLength) report('minLength', `Use at least ${minLength} graphemes.`);
    if (maxLength !== undefined && count > maxLength) report('maxLength', `Use at most ${maxLength} graphemes.`);
  }
  if (prefix !== undefined && !value.startsWith(prefix)) report('prefix', 'Use the declared prefix.');
  if (charset !== undefined) {
    const allowed = new Set(charset);
    for (const point of value) {
      if (!allowed.has(point)) { report('charset', 'Use only the allowed characters.'); break; }
    }
  }
  if (format !== undefined && !fitsFormat(format, value)) {
    const message = format === 'email' ? 'Use an email address with a qualified domain.' : 'Use an HTTP(S) URL.';
    report('format', message);
  }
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
  const scale = Math.min(...parts.map(([, exponent]) => exponent));
  const [integer, origin, increment] = parts.map(([n, exponent]) => n * 10n ** BigInt(exponent - scale));
  return (integer - origin) % increment === 0n;
}

/** @param {number} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkNumber(value, { min, max, step }, report) {
  if (min !== undefined && value < min) report('min', `Use a number of at least ${min}.`);
  if (max !== undefined && value > max) report('max', `Use a number of at most ${max}.`);
  if (step !== undefined && !onStep(value, min ?? 0, step)) {
    report('step', `Use increments of ${step} from ${min ?? 0}.`);
  }
}

/** @param {unknown} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkMedia(value, { altRequired, minAspectRatio, maxAspectRatio }, report) {
  if (altRequired && !nonblank(own(value, 'alt'))) report('altRequired', 'Add alternative text.', '.alt');
  if (minAspectRatio === undefined && maxAspectRatio === undefined) return;
  const width = own(value, 'width'), height = own(value, 'height');
  let aspect = own(value, 'aspectRatio');
  if (width !== undefined || height !== undefined) aspect = positive(width) && positive(height) ? width / height : NaN;
  if (minAspectRatio !== undefined && (!positive(aspect) || aspect < minAspectRatio))
    report('minAspectRatio', `Use a ratio of at least ${minAspectRatio}.`, '.aspectRatio');
  if (maxAspectRatio !== undefined && (!positive(aspect) || aspect > maxAspectRatio))
    report('maxAspectRatio', `Use a ratio of at most ${maxAspectRatio}.`, '.aspectRatio');
}

/** @param {FieldConstraints} constraints @param {ReportRule} report */
function checkValue(type, constraints, value, report) {
  if (typeof value === 'string') checkText(value, constraints, report);
  if (typeof value === 'number') checkNumber(value, constraints, report);
  if (type === 'image') checkMedia(value, constraints, report);
  if (constraints.enum !== undefined && !constraints.enum.some((choice) => choice === value))
    report('enum', 'Choose one of the declared values.');
}

/**
 * Findings follow field, rule, then web/email/tui order. Schema, type and unsafe links always block.
 * Severity overrides apply per surface and rule. Optional fields accept null or absence.
 * Inclusive bounds, literal prefixes and code point charsets.
 * URL format accepts HTTP(S). URL fields also accept local, mailto and tel links.
 * @param {unknown} schema @param {unknown} values @returns {FieldDiagnostic[]}
 */
export function validateFieldRules(schema, values) {
  /** @type {FieldDiagnostic[]} */ const findings = [];
  /** @param {SurfaceSeverity} [policy] @param {Rule} [rule] */
  function add(code, path, message, policy, rule) {
    for (const surface of SURFACES) {
      const severity = rule === undefined ? 'blocking' : own(own(policy, surface), rule) ?? 'blocking';
      findings.push({ code, path, message, surface, severity });
    }
  }
  const fields = own(schema, 'fields');
  if (!isDataRecord(schema) || !fieldPath(own(schema, 'type')) || !dense(fields)) {
    add('field-schema', 'schema', 'Supply a schema type and field list.');
    return findings;
  }
  if (!isDataRecord(values)) {
    add('field-values', 'values', 'Supply a record of stored field values.');
    return findings;
  }
  const seen = new Set();
  for (let index = 0; index < fields.length; index++) {
    const field = own(fields, index), path = `schema.fields[${index}]`;
    const name = own(field, 'name'), type = own(field, 'type'), parts = fieldPath(name);
    const required = own(field, 'required'), constraints = own(field, 'constraints'), policy = own(field, 'severity');
    if (!isDataRecord(field) || !parts || !isFieldType(type) || !text(own(field, 'title')) ||
      (Object.hasOwn(field, 'required') && !bool(required))) {
      add('field-schema', path, 'Use a safe path, type, title and optional required flag.');
      continue;
    }
    if (seen.has(name)) { add('field-duplicate', `${path}.name`, 'Declare this field path once.'); continue; }
    seen.add(name);
    const rulesOk = !Object.hasOwn(field, 'constraints') || validConstraints(type, constraints);
    const severityOk = !Object.hasOwn(field, 'severity') || validSeverity(policy);
    if (!rulesOk) add('field-constraints', `${path}.constraints`, 'Use valid constraints for this field type.');
    if (!severityOk) add('field-severity', `${path}.severity`, 'Use supported surfaces and severities.');
    if (!rulesOk || !severityOk) continue;

    const value = parts.reduce((record, key) => isDataRecord(record) ? own(record, key) : undefined, values);
    const at = `values.${name}`;
    /** @type {ReportRule} */
    const report = (rule, message, suffix = '') => {
      const code = rule.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
      add('field-' + code, at + suffix, message, policy, rule);
    };
    if (value == null) {
      if (required) report('required', 'Supply a value for this field.');
    } else if (!(type === 'url' ? text(value) : acceptsFieldValue(type, value))) {
      add('field-value', at, 'Use the declared field type.');
    } else if (type === 'url' && !safeLink(value)) {
      add('field-url', at, 'Supply a safe link target.');
    } else if (required && (type === 'string' || type === 'text') && !nonblank(value)) {
      report('required', 'Supply a value for this field.');
    } else {
      checkValue(type, { __proto__: null, ...constraints }, value, report);
    }
  }
  return findings;
}
