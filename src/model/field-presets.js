/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {{ ok: true, value: string | number } | { ok: false, findings: Finding[] }} Normalization */

const STATUSES = Object.freeze(['draft', 'in-review', 'published', 'archived']);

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

/** @param {unknown} input */
function date(input) {
  if (typeof input !== 'string') return;
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(input);
  if (!match) return;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year > 0 && day > 0 && day <= days[month - 1]) return input;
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

/** @param {unknown} input */
function money(input) {
  if (typeof input !== 'string') return;
  const match = /^([a-zA-Z]{3}) +(-?)(0|[1-9]\d*)(?:\.(\d+))?$/.exec(input);
  if (!match) return;
  const [, code, sign, whole, fraction = ''] = match;
  const currency = code.toUpperCase();
  const digits = MINOR_UNITS.get(currency);
  if (digits === undefined || fraction.length > digits) return;
  const prefix = whole === '0' && !/[1-9]/.test(fraction) ? '' : sign;
  const decimal = digits === 0 ? '' : '.' + fraction.padEnd(digits, '0');
  return currency + ' ' + prefix + whole + decimal;
}

const MAIL_ATOM = /^[a-zA-Z0-9!#$%&'*+/=?^_\x60{|}~-]+$/;
const DOMAIN_LABEL = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

/** @param {unknown} input */
function email(input) {
  if (typeof input !== 'string' || input.length > 254) return;
  const parts = input.split('@');
  if (parts.length !== 2) return;
  const [local, domain] = parts;
  if (local.length > 64 || !local.split('.').every((atom) => MAIL_ATOM.test(atom))) return;
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((label) => DOMAIN_LABEL.test(label)) || !/[a-zA-Z]/.test(labels.at(-1))) {
    return;
  }
  return local + '@' + domain.toLowerCase();
}

/** @param {unknown} input */
function url(input) {
  if (typeof input !== 'string' || /[\s\\\p{Cc}\p{Cf}]|%(?![0-9a-fA-F]{2})/u.test(input)) return;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(input)?.[1];
  if (!authority || authority.includes('@')) return;
  try {
    return new URL(input).href;
  } catch {
    return undefined;
  }
}

/** @param {unknown} input */
function status(input) {
  if (typeof input !== 'string' || !/^[a-zA-Z-]+$/.test(input)) return;
  const id = input.toLowerCase();
  return STATUSES.find((option) => option === id);
}

/** @param {unknown} input */
function slug(input) {
  if (typeof input !== 'string' || !/^[a-zA-Z0-9]+(?:(?: +|-)[a-zA-Z0-9]+)*$/.test(input)) return;
  return input.toLowerCase().replace(/ +/g, '-');
}

/** @param {unknown} input */
function percentage(input) {
  const decimal = /^(?:(?:0|[1-9]\d?)(?:\.\d+)?|100(?:\.0+)?)$/;
  if (typeof input === 'string') {
    const points = input.replace(/ ?%$/, '');
    if (!decimal.test(points)) return;
    input = Number(points);
    if (input === 0 && /[1-9]/.test(points)) return;
  }
  if (typeof input === 'number' && input >= 0 && input <= 100) return input + 0;
}

/** @type {Record<keyof typeof FIELD_PRESETS, (input: unknown) => string | number | undefined>} */
const normalizers = { date, money, email, url, status, slug, percentage };

/**
 * Normalize a supplied value after stripping surrounding ASCII spaces. Callers handle optional values.
 * @param {unknown} name @param {unknown} input @param {string} [path] @returns {Normalization}
 */
export function normalizeFieldValue(name, input, path = 'value') {
  if (typeof name !== 'string' || !Object.hasOwn(FIELD_PRESETS, name)) {
    return { ok: false, findings: [{ code: 'field-preset', path, message: 'Choose a supported field preset.' }] };
  }
  const value = normalizers[name](typeof input === 'string' ? input.replace(/^ +| +$/g, '') : input);
  if (value === undefined) {
    return { ok: false, findings: [{ code: 'field-' + name, path, message: FIELD_PRESETS[name].hint }] };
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
  if (Object.is(result.value, value)) return [];
  return [{ code: 'field-canonical', path, message: 'Use the canonical format for this field preset.' }];
}
