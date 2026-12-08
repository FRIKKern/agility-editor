/** @typedef {import('./types.js').Finding & { surface?: import('./surface-id.js').Tier1SurfaceId }} Finding */

const SURFACES = ['web', 'email', 'tui'];
const EMPTY_DOC = Object.freeze({ blocks: Object.freeze([]) });
const SEGMENT = /^[a-z_][a-z\d_-]*$/i;
const RESERVED = /^(?:__proto__|prototype|constructor)$/;
const UNSAFE_LINK = /[\s\\\p{Cc}\p{Cf}\p{Cs}]|%(?![\da-f]{2})|%(?:[01][\da-f]|7f)/iu;

// ISO 4217 minor units.
const MINOR_UNITS = new Map([
  'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF',
  '',
  'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW'
    + ' CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF'
    + ' IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MVR MWK'
    + ' MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP'
    + ' SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG'
    + ' YER ZAR ZMW ZWG',
  'BHD IQD JOD KWD LYD OMR TND', 'CLF UYW',
].flatMap((codes, digits) => codes ? codes.split(' ').map((code) => [code, digits]) : []));

function plain(value) {
  const proto = value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** @returns {never} */
function invalid(path, message) {
  throw Object.assign(new TypeError(`${path}: ${message}`), { path, detail: message });
}

function own(value, key, path = key) {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (slot && !(slot.enumerable && Object.hasOwn(slot, 'value'))) invalid(path, 'expected a data property');
  return slot?.value;
}

/** @returns {[string, any][]} */
function slots(value, path) {
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : plain(value))) invalid(path, 'invalid data shape');
  const length = list && Object.getOwnPropertyDescriptor(value, 'length').value;
  if (length && !(Object.hasOwn(value, 0) && Object.hasOwn(value, length - 1))) invalid(path, 'expected dense array');
  const keys = Reflect.ownKeys(value);
  if (list && (keys.pop() !== 'length' || keys.length !== length)) invalid(path, 'expected dense array');
  return keys.map((key, index) => {
    if (typeof key !== 'string' || (list && key !== String(index))) invalid(path, 'invalid key');
    return [key, own(value, key, `${path}.${key}`)];
  });
}

function copy(value, path, active = new Set()) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (active.has(value)) invalid(path, 'expected acyclic data');
  const entries = slots(value, path);
  active.add(value);
  for (const entry of entries) entry[1] = copy(entry[1], `${path}.${entry[0]}`, active);
  active.delete(value);
  if (Array.isArray(value)) return entries.map(([, item]) => item);
  return Object.fromEntries(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

function freeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
}

function record(value, path) {
  if (!plain(value)) invalid(path, 'expected a record');
  return Object.setPrototypeOf(Object.fromEntries(slots(value, path)), null);
}

function surface(id, path = 'surfaceId') {
  if (id === 'mail') return 'email';
  if (id !== undefined && !SURFACES.includes(id)) invalid(path, 'invalid surface');
  return id;
}

const settings = (options) => surface(record(options, 'options').surfaceId);

const text = (value) => typeof value === 'string';
const nonblank = (value) => text(value) && value.trim().length > 0;
const scalar = (value) => nonblank(value) || typeof value === 'boolean' || Number.isFinite(value);
const rich = (type) => type === 'portableDoc' || type === 'rich-text';
function mailbox(value) {
  if (!text(value) || value.length > 254) return;
  const atom = "[\\w!\\x23$%&'*+/=?^\x60{|}~-]+";
  const label = '[a-z\\d](?:[a-z\\d-]{0,61}[a-z\\d])?';
  const match = new RegExp(`^(${atom}(?:\\.${atom})*)@(${label}(?:\\.${label})+)$`, 'i').exec(value);
  if (match && match[1].length <= 64 && /[a-z]/i.test(match[2].split('.').at(-1)))
    return match[1] + '@' + match[2].toLowerCase();
}

function link(value, media = false) {
  if (!text(value) || UNSAFE_LINK.test(value)) return;
  if (/^(?:\/(?!\/)|\.\.?\/)/.test(value) || (!media && /^[?#]/.test(value))) return value;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (authority && !authority.includes('@') && URL.canParse(value)) return new URL(value).href;
  const address = !media && /^mailto:/i.test(value) && !/[?#%]/.test(value) && mailbox(value.slice(7));
  if (address) return 'mailto:' + address;
  if (!media && /^tel:\+?\d+(?:[.-]\d+)*$/i.test(value)) return 'tel:' + value.slice(4);
}

function money(value) {
  const match = text(value) && /^([a-z]{3}) +(-?)(0|[1-9]\d*)(?:\.(\d+))?$/i.exec(value);
  if (!match) return;
  const [, code, sign, whole, fraction = ''] = match;
  const unit = code.toUpperCase(), digits = MINOR_UNITS.get(unit);
  if (digits === undefined || fraction.length > digits) return;
  return unit + ' ' + (/[1-9]/.test(whole + fraction) ? sign : '') + whole
    + (digits ? '.' + fraction.padEnd(digits, '0') : '');
}

function choices(value, path, labels = false) {
  const list = Array.isArray(value), entries = slots(value, path);
  const ids = new Set(entries.map(([key, item]) => {
    if (list ? !scalar(item) : !labels || !nonblank(key) || !nonblank(item)) invalid(path, 'invalid choice');
    return list ? item : key;
  }));
  if (!ids.size || ids.size !== entries.length) invalid(path, 'invalid choices');
  return ids;
}

function date(value) {
  if (!text(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return;
  const date = new Date(value);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)) return value;
}

function image(value) {
  if (text(value)) return link(value, true);
  if (!plain(value)) return;
  const src = link(own(value, 'src'), true), alt = own(value, 'alt');
  if (src && (alt === undefined || text(alt))) return { ...value, src };
}

const textValue = (value) => text(value) ? value : undefined;
function portableDoc(value) {
  const blocks = plain(value) && own(value, 'blocks');
  if (Array.isArray(blocks) && blocks.every(plain)) return value;
}

const normalizers = {
  text: textValue, string: textValue, currency: money, date, email: mailbox, image, portableDoc,
  'rich-text': portableDoc,
  url: (value) => link(value),
  boolean: (value) => typeof value === 'boolean' ? value : undefined,
  number: (value) => Number.isFinite(value) ? value + 0 : undefined,
  enum: (value, ids) => ids.has(value) ? value : undefined,
  list: (value, ids) => Array.isArray(value) && value.every(ids ? (item) => ids.has(item) : nonblank)
    ? value : undefined,
};

function capture(findings, code, run) {
  try { return run(); } catch (error) {
    if (!findings || !Object.hasOwn(error ?? {}, 'detail')) throw error;
    findings.push({ code, path: error.path, message: error.detail });
  }
}

function inspect(field, path, findings = undefined) {
  const { type, required, options, constraints = {}, surfaceDefaults = {}, default: value } = record(field, path);
  if (!text(type) || !Object.hasOwn(normalizers, type)) invalid(path + '.type', 'invalid type');
  if (required !== undefined && typeof required !== 'boolean') invalid(path + '.required', 'expected boolean');
  const ids = type === 'enum' || (type === 'list' && options !== undefined)
    ? choices(options, path + '.options', true) : undefined;
  const { min, max, enum: members } = record(constraints, path + '.constraints');
  if ([min, max].some((n) => n !== undefined && !Number.isFinite(n)) || min > max)
    invalid(path + '.constraints', 'invalid bounds');
  const allowed = members !== undefined && choices(members, path + '.constraints.enum');
  const convert = (input, at) => input === undefined ? undefined : capture(findings, 'field-default', () => {
    const next = normalizers[type](copy(input, at), ids);
    const outside = typeof next === 'number' && (next < min || next > max);
    if (next === undefined || outside || (allowed && !allowed.has(next))) invalid(at, 'invalid default value');
    const blank = text(next) ? !nonblank(next)
      : rich(type) ? !next.blocks.length : Array.isArray(next) && !next.length;
    if (!required || !blank) return freeze(next);
  });
  const canonical = convert(value, path + '.default'), at = path + '.surfaceDefaults';
  const bySurface = record(surfaceDefaults, at);
  if (Object.hasOwn(bySurface, 'mail') && Object.hasOwn(bySurface, 'email')) invalid(at, 'conflicting mail and email');
  for (const key of Object.keys(bySurface)) surface(key, at);
  const overrides = new Map(SURFACES.map((id) => {
    const key = id === 'email' && Object.hasOwn(bySurface, 'mail') ? 'mail' : id;
    return [id, convert(bySurface[key], `${at}.${key}`)];
  }));
  const empty = required ? null : type === 'text' || type === 'string' ? ''
    : rich(type) ? EMPTY_DOC : type === 'list' ? Object.freeze([]) : null;
  return (id) => overrides.get(id) ?? canonical ?? empty;
}

function schemaFields(schema) {
  const { fields } = record(schema, 'schema');
  if (!Array.isArray(fields)) invalid('schema.fields', 'expected a field list');
  const entries = slots(fields, 'schema.fields').map(([index, field]) => {
    const path = `schema.fields[${index}]`, name = plain(field) && own(field, 'name', path);
    const parts = text(name) ? name.split('.') : [];
    if (!parts.length || parts.some((key) => !SEGMENT.test(key) || RESERVED.test(key))) invalid(path, 'invalid name');
    return { field, path, parts };
  });
  const paths = entries.map(({ parts }) => parts.join('.') + '.').sort();
  if (paths.some((path, i) => paths[i + 1]?.startsWith(path))) invalid('schema.fields', 'overlapping paths');
  return entries;
}

export function resolveFieldDefault(fieldSpec, surfaceId = undefined, options = {}) {
  const id = settings(options);
  return inspect(fieldSpec, 'field')(surface(surfaceId) ?? id ?? 'web');
}

export function hydrateMissingFields(schema, doc, options = {}) {
  if (!plain(doc)) invalid('doc', 'expected a record');
  const id = settings(options), next = copy(doc, 'doc');
  const write = (parent, key, value) =>
    Object.defineProperty(parent, key, { value, enumerable: true, writable: true, configurable: true });
  for (const { field, path, parts } of schemaFields(schema)) {
    const select = inspect(field, path);
    let parent = next;
    const key = parts.pop();
    for (const part of parts) {
      parent = own(parent, part) ?? write(parent, part, {})[part];
      if (!plain(parent)) invalid(path, 'expected a record at the field path');
    }
    if (own(parent, key) == null) write(parent, key, select(id));
  }
  return freeze(next);
}

/** @returns {readonly Readonly<Finding>[]} */
export function auditFieldDefaults(schema, options = {}) {
  const findings = [], selected = capture(findings, 'field-default-options', () => settings(options));
  const fields = capture(findings, 'field-schema', () => schemaFields(schema)) ?? [];
  for (const { field, path } of fields) {
    const select = capture(findings, 'field-schema', () => inspect(field, path, findings));
    if (!select || own(field, 'required') !== true) continue;
    for (const id of selected === undefined ? SURFACES : [selected]) {
      if (select(id) === null) findings.push({
        code: 'field-default-required', path, message: 'required field needs a usable default', surface: id,
      });
    }
  }
  return freeze(findings);
}
