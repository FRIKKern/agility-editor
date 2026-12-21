import { normalizeFieldValue } from './field-presets.js';
import { addSet, apply, BigIntSaved, countGraphemes, has, inSet, isFiniteSaved, isPureRecord as pure,
  isSafeIntegerSaved, itemAt, mathMinSaved, newSet, objectKeysSaved, ownValue as own, readList,
  readRecord as rec, regexExec, someCodePoint, strLower, strSlice, strSplit, strStartsWith, strTrim }
  from './field-rules-read.js';

/** @typedef {import('./field-rules.js').ReportRule} ReportRule */
/** @typedef {import('./field-rules.js').FieldConstraints} FieldConstraints */

export const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const UNSAFE_URL_TEXT = /[\s\\\p{Cc}\p{Cf}\p{Cs}]|%(?![\da-fA-F]{2})|%(?:[01][\da-fA-F]|7[fF])/u;
const UNSAFE_EMAIL_TEXT = /[\s\p{Cc}\p{Cf}]/u;
const LOCAL_LINK = /^(?:\/(?!\/)|[?#]|\.\.?\/)/, MAILTO = /^mailto:/i, TEL_LINK = /^tel:/i;
const QS_PERCENT = /[?#%]/, TEL_SHAPE = /^tel:\+?[0-9]+(?:[.-][0-9]+)*$/i;

const matches = (re, s) => apply(regexExec, re, [s]) !== null;
export const strTest = matches;
export const lower = (s) => apply(strLower, s, []);
const slice = (s, a, b) => apply(strSlice, s, b === undefined ? [a] : [a, b]);
export const trim = (s) => apply(strTrim, s, []);
export const starts = (s, p) => apply(strStartsWith, s, [p]);
const split = (s, sep) => apply(strSplit, s, [sep]);
export const keysOf = (obj) => /** @type {string[]} */ (apply(objectKeysSaved, undefined, [obj]));
export const text = (v) => typeof v === 'string';
export const nonempty = (v) => text(v) && v.length > 0;
export const nonblank = (v) => text(v) && trim(v).length > 0;
export const whole = (v) => apply(isSafeIntegerSaved, undefined, [v]) && /** @type {number} */ (v) >= 0;
export const positive = (v) => apply(isFiniteSaved, undefined, [v]) && /** @type {number} */ (v) > 0;
export const bool = (v) => typeof v === 'boolean';
export const finite = (v) => apply(isFiniteSaved, undefined, [v]);

export const fitsFormat = (format, value) =>
  !matches(format === 'url' ? UNSAFE_URL_TEXT : UNSAFE_EMAIL_TEXT, value)
  && normalizeFieldValue(format, value).ok;

/** @param {unknown} value */
export function safeLink(value) {
  if (typeof value !== 'string' || matches(UNSAFE_URL_TEXT, value)) return false;
  if (matches(LOCAL_LINK, value)) return true;
  if (matches(MAILTO, value)) {
    const box = slice(value, 7);
    return !matches(QS_PERCENT, box) && fitsFormat('email', box);
  }
  return matches(TEL_LINK, value) ? matches(TEL_SHAPE, value) : fitsFormat('url', value);
}

/** A field value of the right shape, with all built-ins taken at load and media src/alt read through
 * the shared snapshot. Returns false for anything else. @param {unknown} value */
export function acceptsValue(type, value) {
  if (type === 'string' || type === 'text') return typeof value === 'string';
  if (type === 'boolean') return typeof value === 'boolean';
  if (type === 'number') return typeof value === 'number' && apply(isFiniteSaved, undefined, [value]);
  if (type === 'image') {
    const src = typeof value === 'string' ? value : own(value, 'src');
    const alt = own(value, 'alt');
    return typeof src === 'string' && trim(src).length > 0
      && (alt === undefined || typeof alt === 'string');
  }
  if (type === 'portableDoc') return readList(own(value, 'blocks')) !== null;
  return false;
}

/** @param {unknown} choices */
function validEnum(type, choices) {
  const list = readList(choices);
  if (!list || !list.length) return false;
  const seen = newSet();
  for (let i = 0; i < list.length; i++) {
    const value = itemAt(list, i);
    if (inSet(seen, value)) return false;
    if (!(type === 'url' ? safeLink(value) : acceptsValue(type, value))) return false;
    addSet(seen, value);
  }
  return true;
}

const TEXT_RULES = /** @type {Record<string, (v: unknown) => boolean>} */ ({ __proto__: null,
  minLength: whole, maxLength: whole, prefix: nonempty, charset: nonempty,
  format: (v) => v === 'url' || v === 'email' });
const NUMBER_RULES = /** @type {Record<string, (v: unknown) => boolean>} */ ({ __proto__: null,
  min: finite, max: finite, step: positive });
const MEDIA_RULES = /** @type {Record<string, (v: unknown) => boolean>} */ ({ __proto__: null,
  altRequired: bool, minAspectRatio: positive, maxAspectRatio: positive });
const RULES_BY_TYPE = /** @type {Record<string, Record<string, (v: unknown) => boolean>>} */
  ({ __proto__: null, string: TEXT_RULES, text: TEXT_RULES, url: TEXT_RULES,
    number: NUMBER_RULES, image: MEDIA_RULES });
const ENUM_TYPES = newSet();
addSet(ENUM_TYPES, 'string'); addSet(ENUM_TYPES, 'text'); addSet(ENUM_TYPES, 'url');
addSet(ENUM_TYPES, 'number'); addSet(ENUM_TYPES, 'boolean');
const RULE_NAMES = newSet();
const _ruleList = ['required', 'enum', 'minLength', 'maxLength', 'prefix', 'charset', 'format',
  'min', 'max', 'step', 'altRequired', 'minAspectRatio', 'maxAspectRatio'];
for (let i = 0; i < _ruleList.length; i++) addSet(RULE_NAMES, _ruleList[i]);

/** Precomputed kebab-case finding code per rule, so the report path uses no runtime regex replace. */
export const FIELD_CODE = /** @type {Record<string, string>} */ ({ __proto__: null,
  required: 'field-required', enum: 'field-enum',
  minLength: 'field-min-length', maxLength: 'field-max-length',
  prefix: 'field-prefix', charset: 'field-charset', format: 'field-format',
  min: 'field-min', max: 'field-max', step: 'field-step',
  altRequired: 'field-alt-required',
  minAspectRatio: 'field-min-aspect-ratio', maxAspectRatio: 'field-max-aspect-ratio' });

/** @param {Record<string, unknown>} data @param {string} key @param {number} fallback */
const num = (data, key, fallback) => has(data, key) ? /** @type {number} */ (data[key]) : fallback;

/** @param {string} type @param {unknown} rules */
export function validConstraints(type, rules) {
  if (!pure(rules)) return false;
  const data = rec(rules);
  const validators = has(RULES_BY_TYPE, type) ? RULES_BY_TYPE[type] : { __proto__: null };
  const keys = keysOf(data);
  for (let i = 0; i < keys.length; i++) {
    const rule = keys[i], value = data[rule];
    if (rule === 'enum' && inSet(ENUM_TYPES, type)) { if (!validEnum(type, value)) return false; }
    else if (!has(validators, rule) || !validators[rule](value)) return false;
  }
  return !(type === 'url' && data.format === 'email')
    && num(data, 'min', -Infinity) <= num(data, 'max', Infinity)
    && num(data, 'minLength', 0) <= num(data, 'maxLength', Infinity)
    && num(data, 'minAspectRatio', 0) <= num(data, 'maxAspectRatio', Infinity);
}

/** @param {string} name */
function knownSurface(name) {
  for (let i = 0; i < SURFACES.length; i++) if (SURFACES[i] === name) return true;
  return false;
}

/** @param {unknown} policy */
export function validSeverity(policy) {
  if (!pure(policy)) return false;
  const surfaces = rec(policy), names = keysOf(surfaces);
  for (let i = 0; i < names.length; i++) {
    const surface = names[i];
    if (!knownSurface(surface) || !pure(surfaces[surface])) return false;
    const entries = rec(surfaces[surface]), ruleKeys = keysOf(entries);
    for (let j = 0; j < ruleKeys.length; j++) {
      const rule = ruleKeys[j], s = entries[rule];
      if (!inSet(RULE_NAMES, rule) || (s !== 'blocking' && s !== 'warning')) return false;
    }
  }
  return true;
}

/** @param {string} value @param {FieldConstraints} rules @param {ReportRule} report */
function checkText(value, { minLength, maxLength, prefix, charset, format }, report) {
  if (minLength !== undefined || maxLength !== undefined) {
    const limit = maxLength === undefined ? minLength : maxLength + 1;
    const count = limit > 0 ? countGraphemes(value, limit) : 0;
    if (minLength !== undefined && count < minLength) report('minLength', `Use at least ${minLength} graphemes.`);
    if (maxLength !== undefined && count > maxLength) report('maxLength', `Use at most ${maxLength} graphemes.`);
  }
  if (prefix !== undefined && !starts(value, prefix)) report('prefix', 'Use the declared prefix.');
  if (charset !== undefined) {
    const allowed = newSet();
    someCodePoint(charset, (c) => { addSet(allowed, c); });
    if (someCodePoint(value, (c) => !inSet(allowed, c))) report('charset', 'Use only the allowed characters.');
  }
  if (format !== undefined && !fitsFormat(format, value))
    report('format', format === 'email' ? 'Use an email address with a qualified domain.' : 'Use an HTTP(S) URL.');
}

/** @param {number} value @returns {[bigint, number]} */
function decimalParts(value) {
  const parts = split(`${value}`, 'e');
  const mantissa = parts[0], exponent = parts.length > 1 ? parts[1] : '0';
  const dot = split(mantissa, '.');
  const integer = dot[0], fraction = dot.length > 1 ? dot[1] : '';
  return [BigIntSaved(integer + fraction), +exponent - fraction.length];
}

/** Align the numbers by their shortest decimal spellings before testing divisibility. */
function onStep(value, base, step) {
  const a = decimalParts(value), b = decimalParts(base), c = decimalParts(step);
  const scale = apply(mathMinSaved, undefined, [a[1], b[1], c[1]]);
  const toBig = (/** @type {[bigint, number]} */ p) => p[0] * 10n ** BigIntSaved(p[1] - scale);
  return (toBig(a) - toBig(b)) % toBig(c) === 0n;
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
export function checkValue(type, constraints, value, report) {
  if (typeof value === 'string') checkText(value, constraints, report);
  if (typeof value === 'number') checkNumber(value, constraints, report);
  if (type === 'image') checkMedia(value, constraints, report);
  const choices = readList(constraints.enum);
  if (choices) {
    let matched = false;
    for (let i = 0; i < choices.length; i++) if (itemAt(choices, i) === value) { matched = true; break; }
    if (!matched) report('enum', 'Choose one of the declared values.');
  }
}
