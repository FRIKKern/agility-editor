const SURFACES = Object.freeze(['web', 'email', 'tui']);
const TEXT = Object.freeze(['string', 'text']);
const STRINGS = Object.freeze([...TEXT, 'url']);
const SCALARS = Object.freeze([...STRINGS, 'number', 'boolean']);
const TYPES = Object.freeze([...SCALARS, 'image', 'portableDoc']);
const FORMATS = { __proto__: null, 'iso-date': date, 'iso-currency-amount': money };
const ORDERED = Object.freeze(['number', ...Object.keys(FORMATS)]);

/** Rules and applicable types or formats. */
export const FIELD_CONSTRAINTS = Object.freeze({
  required: TYPES, minLength: STRINGS, maxLength: STRINGS, format: TEXT, min: ORDERED, max: ORDERED,
  step: Object.freeze(['number']), allowProtocols: Object.freeze(['url']), enum: SCALARS,
});

const INVALID = Symbol();
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const PROTOCOLS = new Set(['http', 'https', 'mailto', 'tel']);
const UNSAFE_LINK = /[\s\\\p{Cc}\p{Cf}\p{Cs}]|%(?![\da-f]{2})|%(?:[01][\da-f]|7f)/iu;
const SEGMENT = /^(?!(?:__proto__|constructor|prototype)$)[a-z_][a-z\d_-]*$/i;
const surfaceId = (surface) => surface === 'mail' ? 'email' : surface;
const fieldPath = (path) => typeof path === 'string' && path.split('.').every((part) => SEGMENT.test(part));

function plain(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return (prototype === Object.prototype || prototype === null) && !Array.isArray(value);
  } catch { return false; }
}

function own(value, key, hidden = false) {
  try {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (slot) return (hidden || slot.enumerable) && Object.hasOwn(slot, 'value') ? slot.value : INVALID;
  } catch { return INVALID; }
}

function list(value) {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return;
    const length = own(value, 'length', true);
    if (!Number.isSafeInteger(length) || Reflect.ownKeys(value).length !== length + 1) return;
    const items = [];
    for (let index = 0; index < length; index++) {
      const item = own(value, index);
      if (item === INVALID || item === undefined) return;
      items.push(item);
    }
    return items;
  } catch { return; }
}

function keys(value) {
  if (plain(value)) try { return Reflect.ownKeys(value); } catch { return; }
}

function protocol(value) {
  if (typeof value !== 'string' || UNSAFE_LINK.test(value)) return;
  if (/^(?:\/(?!\/)|[?#]|\.\.?\/)/.test(value)) return '';
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if ((authority && !authority.includes('@') && URL.canParse(value)) || /^(?:mailto|tel):[^?#:]/i.test(value)) {
    return value.slice(0, value.indexOf(':')).toLowerCase();
  }
}

function date(value) {
  if (typeof value !== 'string' || value.length !== 10 || !/^(?!0000)\d{4}-\d\d-\d\d$/.test(value)) return;
  const time = Date.parse(value + 'T00:00:00Z');
  if (Number.isFinite(time) && new Date(time).toISOString().startsWith(value)) return value;
}

// ISO 4217 minor units from the Money preset.
const MINOR_UNITS = new Map([
  'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF', '',
  'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW'
    + ' CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF'
    + ' IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK'
    + ' MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP'
    + ' SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG'
    + ' YER ZAR ZMW ZWG', 'BHD IQD JOD KWD LYD OMR TND', 'CLF UYW',
].flatMap((codes, digits) => codes ? codes.split(' ').map((code) => /** @type {const} */ ([code, digits])) : []));

function money(value) {
  const match = typeof value === 'string' && /^([a-z]{3}) +(-?)(0|[1-9]\d*)(?:\.(\d+))?$/i.exec(value);
  if (!match || match[0] !== value) return;
  const [, code, sign, whole, fraction = ''] = match;
  const currency = code.toUpperCase(), scale = MINOR_UNITS.get(currency);
  if (scale !== undefined && fraction.length <= scale) {
    return { currency, units: BigInt(sign + whole + fraction.padEnd(scale, '0')) };
  }
}

function fieldValue(type, value) {
  switch (type) {
    case 'number': return Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'url': return protocol(value) !== undefined;
    case 'image': {
      const record = plain(value), src = record ? own(value, 'src') : value;
      const alt = record ? own(value, 'alt') : undefined;
      return typeof src === 'string' && src.trim() !== '' && (alt === undefined || typeof alt === 'string');
    }
    case 'portableDoc': return plain(value) && list(own(value, 'blocks')) !== undefined;
    default: return typeof value === 'string';
  }
}

function required(value) {
  if (value === undefined || typeof value === 'boolean') return () => value === true;
  const entries = keys(value), bySurface = new Map();
  if (!entries) return;
  for (const key of entries) {
    const surface = surfaceId(key), flag = own(value, key);
    if (!SURFACES.includes(surface) || typeof flag !== 'boolean' ||
      (bySurface.has(surface) && bySurface.get(surface) !== flag)) return;
    bySurface.set(surface, flag);
  }
  return (surface) => bySurface.get(surface) === true;
}

const units = (format, value) => format === 'iso-currency-amount' ? value?.units : value;

function rulesFor(type, input) {
  const rules = { __proto__: null };
  if (input === undefined) return rules;
  const entries = keys(input);
  if (!entries) return;
  const format = own(input, 'format'), parse = typeof format === 'string' && FORMATS[format];
  if (format !== undefined && !parse) return;
  for (const key of entries) {
    const bound = key === 'min' || key === 'max', kind = bound ? format ?? type : type;
    if (typeof key !== 'string' || key === 'required' || !Object.hasOwn(FIELD_CONSTRAINTS, key) ||
      !FIELD_CONSTRAINTS[key].includes(kind)) return;
    let value = own(input, key);
    if (bound) value = parse ? parse(value) : Number.isFinite(value) ? value : undefined;
    if (key.endsWith('Length') && (!Number.isSafeInteger(value) || value < 0)) return;
    if (key === 'step' && (!Number.isFinite(value) || value <= 0)) return;
    if (key === 'enum' || key === 'allowProtocols') {
      value = list(value)?.map((item) => key === 'enum' ? item :
        typeof item === 'string' ? item.toLowerCase().replace(/:$/, '') : INVALID);
      const accepts = key === 'enum' ? (item) => fieldValue(type, item) : (item) => PROTOCOLS.has(item);
      if (!value?.length || new Set(value).size !== value.length || !value.every(accepts)) return;
    }
    if (value === undefined || value === INVALID) return;
    rules[key] = value;
  }
  const { min, max, minLength, maxLength } = rules;
  if (format === 'iso-currency-amount' && min && max && min.currency !== max.currency) return;
  if (units(format, min) > units(format, max) || minLength > maxLength) return;
  return rules;
}

const tolerance = (a, b) => Math.max(Math.abs(a), Math.abs(b)) * (2 * Number.EPSILON);
const above = (a, b) => a > b && (typeof a !== 'number' || a - b > tolerance(a, b));

/** @returns {[bigint, number]} */
function decimal(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return [BigInt(whole + fraction), Number(exponent) - fraction.length];
}

function onStep(value, base, step) {
  // Bound tolerance relative to the step.
  const slack = Math.min(tolerance(value, base), step * 1e-7);
  const parts = [value, base, step, slack].map(decimal), scale = Math.min(...parts.map(([, exp]) => exp));
  const [point, start, period, limit] = parts.map(([n, exp]) => n * 10n ** BigInt(exp - scale));
  const offset = ((point - start) % period + period) % period;
  return offset <= limit || period - offset <= limit;
}

function checkValue(type, value, rules, report) {
  if (!fieldValue(type, value)) return report('value', 'Invalid field value.');
  const { minLength, maxLength, min, max, step, allowProtocols, format } = rules;
  if (minLength !== undefined || maxLength !== undefined) {
    let count = 0;
    for (const _ of GRAPHEMES.segment(value)) if (++count > (maxLength ?? minLength)) break;
    if (count < minLength) report('min-length', 'Too few graphemes.');
    if (count > maxLength) report('max-length', 'Too many graphemes.');
  }
  if (allowProtocols && !allowProtocols.includes(protocol(value))) report('allow-protocols', 'Scheme disallowed.');
  const ordered = format ? FORMATS[format](value) : value;
  const currency = format === 'iso-currency-amount' && (min?.currency ?? max?.currency);
  if (ordered === undefined || (currency && currency !== ordered.currency)) {
    report('format', 'Invalid format or currency.');
  } else {
    const point = units(format, ordered);
    if (min !== undefined && above(units(format, min), point)) report('min', 'Below the minimum.');
    if (max !== undefined && above(point, units(format, max))) report('max', 'Above the maximum.');
  }
  if (step !== undefined && !onStep(value, min ?? 0, step)) report('step', 'Invalid increment.');
  if (rules.enum && !rules.enum.includes(value)) report('enum', 'Value outside enum.');
}

function inspect(schema, values, selection) {
  const findings = [], names = new Set();
  const finish = () => Object.freeze({ ok: !findings.length, findings: Object.freeze(findings) });
  const add = (rule, path, message, surface = undefined) => {
    const code = 'field-' + rule;
    findings.push(Object.freeze(surface ? { code, path, message, surface } : { code, path, message }));
  };
  const fields = plain(schema) && fieldPath(own(schema, 'type')) && list(own(schema, 'fields'));
  if (!fields) add('schema', 'schema', 'Invalid schema.');
  if (selection && !plain(values)) add('values', 'values', 'Expected a record.');
  if (selection?.some((surface) => !SURFACES.includes(surface))) add('surface', 'surface', 'Unknown surface.');
  if (findings.length) return finish();
  for (const [index, field] of fields.entries()) {
    const path = `schema.fields[${index}]`, record = plain(field);
    const name = record && own(field, 'name'), type = record && own(field, 'type');
    if (!fieldPath(name) || !TYPES.includes(type) || typeof own(field, 'title') !== 'string') {
      add('schema', path, 'Invalid path, type or title.');
      continue;
    }
    if (names.has(name)) { add('duplicate', path + '.name', 'Duplicate path.'); continue; }
    names.add(name);
    const needed = required(own(field, 'required')), rules = rulesFor(type, own(field, 'constraints'));
    if (!needed) add('required', path + '.required', 'Invalid flags.');
    if (!rules) add('constraints', path + '.constraints', 'Invalid constraints.');
    if (!needed || !rules || !selection) continue;
    const value = name.split('.').reduce((record, key) => record == null ? undefined :
      plain(record) ? own(record, key) : INVALID, values);
    const at = `values.${name}`;
    const blank = typeof value === 'string' && value.trim() === '';
    if (value == null || blank) for (const surface of selection) {
      if (needed(surface)) add('required', at, 'Supply a value.', surface);
    }
    if (value != null) checkValue(type, value, rules, (rule, message) => {
      for (const surface of selection) if (!blank || !needed(surface)) add(rule, at, message, surface);
    });
  }
  return finish();
}

export const auditFieldSchemaConstraints = (schema) => inspect(schema, undefined, undefined);

export const validateFieldConstraints = (schema, values, surface) =>
  inspect(schema, values, surface === undefined ? SURFACES : [surfaceId(surface)]);
