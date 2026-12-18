// Field presets: the formats a document field may take (date, money, email, URL, status, slug, percentage), and a
// value normalized to its canonical form. A value is read by its type only: an object or proxy is never coerced, so
// no getter, trap or toString runs. Every built-in a value passes through is taken at module load, so a page that
// later replaces a RegExp, String, Array, Map, URL, Number or Object member, or plants an index on a prototype,
// changes no answer: no regular expression's replace or split, no iterator and no prototype index is reached, and
// lists are written as own data. Answers are fresh literals, so no setter on Object.prototype sees them.
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {{ ok: true, value: string | number } | { ok: false, findings: Finding[] }} Normalization */

const apply = Reflect.apply, freeze = Object.freeze, hasOwn = Object.hasOwn, same = Object.is;
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
const toNumber = Number, SavedURL = URL, canParse = URL.canParse;
const exec = RegExp.prototype.exec, mapGet = Map.prototype.get, slice = String.prototype.slice;
const lowerCase = String.prototype.toLowerCase, upperCase = String.prototype.toUpperCase;
const urlHref = /** @type {(this: URL) => string} */ (/** @type {PropertyDescriptor} */ (describe(URL.prototype,
  'href')).get);

const STATUSES = Object.freeze(['draft', 'in-review', 'published', 'archived']);
const STATUS_COUNT = STATUSES.length;

/** @param {string} title @param {'string' | 'number' | 'url'} type @param {string} format @param {string} hint */
function preset(title, type, format, hint) {
  return Object.freeze({ title, type, format, hint });
}

export const FIELD_PRESETS = Object.freeze({
  date: preset('Date', 'string', 'iso-date', 'Use a calendar date in YYYY-MM-DD format.'),
  money: preset('Money', 'string', 'iso-currency-amount', 'Use a currency code followed by a decimal amount.'),
  email: preset('Email', 'string', 'email', 'Use a mailbox address with a fully qualified domain.'),
  url: preset('URL', 'url', 'absolute-http-url', 'Use an absolute HTTP or HTTPS URL without credentials.'),
  status: Object.freeze({
    ...preset('Status', 'string', 'enum', 'Choose a listed status.'),
    options: STATUSES,
  }),
  slug: preset('Slug', 'string', 'slug', 'Use ASCII letters and digits separated by single hyphens.'),
  percentage: preset('Percentage', 'number', 'percentage-points', 'Use a number from 0 to 100 in percentage points.'),
});

/** Puts `value` at `key` as own data; no setter runs. @param {object} target @param {number} key
 * @param {unknown} value */
const put = (target, key, value) => define(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
/** Whether `pattern` matches `text`. @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {number} from @param {number} to @returns {string} */
const cut = (text, from, to) => apply(slice, text, [from, to]);
/** @param {string} text @returns {string} */
const lower = (text) => apply(lowerCase, text, []);

/** The parts of `text` between each `mark`, as `text.split(mark)` gives them. @param {string} text
 * @param {string} mark @returns {string[]} */
function parts(text, mark) {
  /** @type {string[]} */ const found = [];
  for (let from = 0, at = 0; at <= text.length; at += 1) {
    if (at < text.length && text[at] !== mark) continue;
    put(found, found.length, cut(text, from, at));
    from = at + 1;
  }
  return found;
}

/** Whether every one of `list` matches `pattern`. @param {string[]} list @param {RegExp} pattern */
function all(list, pattern) {
  for (let i = 0; i < list.length; i += 1) if (!matches(pattern, list[i])) return false;
  return true;
}

/** `text` without its leading and trailing ASCII spaces. @param {string} text */
function trimSpaces(text) {
  let from = 0, to = text.length;
  while (from < to && text[from] === ' ') from += 1;
  while (to > from && text[to - 1] === ' ') to -= 1;
  return cut(text, from, to);
}

const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
// Days in each month of a common year.
const DAYS = freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);

/** @param {unknown} input */
function date(input) {
  if (typeof input !== 'string') return;
  const match = apply(exec, DATE, [input]);
  if (match === null) return;
  const year = toNumber(match[1]), month = toNumber(match[2]), day = toNumber(match[3]);
  if (month < 1 || month > 12) return;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = month === 2 && leap ? 29 : DAYS[month - 1];
  if (year > 0 && day > 0 && day <= days) return input;
}

// ISO 4217 List One, published 2026-09-17. These are the codes with a defined minor unit.
/** @type {[number, string][]} */
const CURRENCY_GROUPS = [
  [0, 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'],
  [2, 'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW'
    + ' CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF'
    + ' IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK'
    + ' MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP'
    + ' SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG'
    + ' YER ZAR ZMW ZWG'],
  [3, 'BHD IQD JOD KWD LYD OMR TND'],
  [4, 'CLF UYW'],
];
const MINOR_UNITS = new Map(CURRENCY_GROUPS.flatMap(([digits, codes]) =>
  codes.split(' ').map((code) => [code, digits])));

const MONEY = /^([a-zA-Z]{3}) +(-?)(0|[1-9]\d*)(?:\.(\d+))?$/;
const NONZERO = /[1-9]/;

/** @param {unknown} input */
function money(input) {
  if (typeof input !== 'string') return;
  const match = apply(exec, MONEY, [input]);
  if (match === null) return;
  /** @type {string} */ const currency = apply(upperCase, match[1], []);
  /** @type {string} */ const sign = match[2], whole = match[3], fraction = match[4] === undefined ? '' : match[4];
  /** @type {number | undefined} */ const digits = apply(mapGet, MINOR_UNITS, [currency]);
  if (digits === undefined || fraction.length > digits) return;
  const prefix = whole === '0' && !matches(NONZERO, fraction) ? '' : sign;
  let decimal = digits === 0 ? '' : '.' + fraction;
  for (let i = fraction.length; digits !== 0 && i < digits; i += 1) decimal += '0';
  return currency + ' ' + prefix + whole + decimal;
}

const MAIL_ATOM = /^[a-zA-Z0-9!#$%&'*+/=?^_\x60{|}~-]+$/;
const DOMAIN_LABEL = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const LETTER = /[a-zA-Z]/;

/** @param {unknown} input */
function email(input) {
  if (typeof input !== 'string' || input.length > 254) return;
  const halves = parts(input, '@');
  if (halves.length !== 2) return;
  const local = halves[0], domain = halves[1];
  if (local.length > 64 || !all(parts(local, '.'), MAIL_ATOM)) return;
  const labels = parts(domain, '.');
  if (labels.length < 2 || !all(labels, DOMAIN_LABEL) || !matches(LETTER, labels[labels.length - 1])) return;
  return local + '@' + lower(domain);
}

const UNSAFE_URL = /[\s\\\p{Cc}\p{Cf}]|%(?![0-9a-fA-F]{2})/u;
const AUTHORITY = /^https?:\/\/([^/?#]+)/i;
const AT = /@/;

/** @param {unknown} input */
function url(input) {
  if (typeof input !== 'string' || matches(UNSAFE_URL, input)) return;
  const match = apply(exec, AUTHORITY, [input]);
  /** @type {string | undefined} */ const authority = match === null ? undefined : match[1];
  if (!authority || matches(AT, authority) || !canParse(input)) return;
  try {
    return apply(urlHref, new SavedURL(input), []);
  } catch {
    return undefined;
  }
}

const STATUS = /^[a-zA-Z-]+$/;

/** @param {unknown} input */
function status(input) {
  if (typeof input !== 'string' || !matches(STATUS, input)) return;
  const id = lower(input);
  for (let i = 0; i < STATUS_COUNT; i += 1) if (STATUSES[i] === id) return STATUSES[i];
}

const SLUG = /^[a-zA-Z0-9]+(?:(?: +|-)[a-zA-Z0-9]+)*$/;

/** @param {unknown} input */
function slug(input) {
  if (typeof input !== 'string' || !matches(SLUG, input)) return;
  const id = lower(input);
  let joined = '';
  for (let at = 0; at < id.length; at += 1) {
    if (id[at] !== ' ') joined += id[at];
    else if (at > 0 && id[at - 1] !== ' ') joined += '-';
  }
  return joined;
}

const DECIMAL = /^(?:(?:0|[1-9]\d?)(?:\.\d+)?|100(?:\.0+)?)$/;

/** @param {unknown} input */
function percentage(input) {
  if (typeof input === 'string') {
    // A closing `%`, and one space before it, are dropped.
    let end = input.length;
    if (end > 0 && input[end - 1] === '%') end -= end > 1 && input[end - 2] === ' ' ? 2 : 1;
    const points = cut(input, 0, end);
    if (!matches(DECIMAL, points)) return;
    input = toNumber(points);
    if (input === 0 && matches(NONZERO, points)) return;
  }
  if (typeof input === 'number' && input >= 0 && input <= 100) return input + 0;
}

/** @type {Record<keyof typeof FIELD_PRESETS, (input: unknown) => string | number | undefined>} */
const normalizers = /** @type {any} */ (freeze({ __proto__: null, date, money, email, url, status, slug, percentage }));

/**
 * Normalize a supplied value after stripping surrounding ASCII spaces. Callers handle optional values.
 * @param {unknown} name @param {unknown} input @param {string} [path] @returns {Normalization}
 */
export function normalizeFieldValue(name, input, path = 'value') {
  if (typeof name !== 'string' || !hasOwn(FIELD_PRESETS, name)) {
    return { ok: false, findings: [{ code: 'field-preset', path, message: 'Choose a supported field preset.' }] };
  }
  const key = /** @type {keyof typeof FIELD_PRESETS} */ (name);
  const value = normalizers[key](typeof input === 'string' ? trimSpaces(input) : input);
  if (value === undefined) {
    return { ok: false, findings: [{ code: 'field-' + name, path, message: FIELD_PRESETS[key].hint }] };
  }
  return { ok: true, value };
}

/**
 * Validate a stored value in its canonical form.
 * @param {unknown} name @param {unknown} value @param {string} [path] @returns {Finding[]}
 */
export function validateFieldValue(name, value, path = 'value') {
  const result = normalizeFieldValue(name, value, path);
  if (result.ok === false) return result.findings;
  if (same(result.value, value)) return [];
  return [{ code: 'field-canonical', path, message: 'Use the canonical format for this field preset.' }];
}
