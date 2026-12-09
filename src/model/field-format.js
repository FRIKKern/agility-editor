import { normalizeFieldValue } from './field-presets.js';
import { isDataRecord } from './intent.js';

/** @typedef {'web' | 'email' | 'tui'} Surface */
/**
 * @typedef {{ fallback?: string, maxWidth?: number } & (
 *   { type: 'date' | 'number' | 'boolean' | 'url' | 'email' | 'rich-text' | 'portableDoc' } |
 *   { type: 'currency', currency?: string } |
 *   { type: 'enum', options: ChoiceOptions } |
 *   { type: 'list', options?: ChoiceOptions }
 * )} FieldFormat
 * @typedef {readonly string[] | Readonly<Record<string, string>>} ChoiceOptions
 */

const SURFACES = new Set(['web', 'email', 'tui']);
const TYPES = new Set(['date', 'number', 'currency', 'boolean', 'url', 'email', 'enum', 'list', 'rich-text',
  'portableDoc']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });
const WIDE = /^[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f]/u;
const WIDE_FORMS = /^[\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
const EMOJI = /\p{Emoji_Presentation}|\p{Regional_Indicator}|\uFE0F|\u20E3/u;

export class FieldFormatError extends TypeError {
  /** @param {string} path @param {string} message */
  constructor(path, message) {
    super(`${path}: ${message}`);
    this.name = 'FieldFormatError';
    this.path = path;
  }
}

/** @param {unknown} input @param {string | number} key */
function own(input, key) {
  if (input !== null && typeof input === 'object') {
    const prop = Object.getOwnPropertyDescriptor(input, key);
    if (prop?.enumerable) return prop.value;
  }
}

/** @param {string} text */
function clean(text) {
  return text.replace(/\p{Cs}/gu, '�').replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Bidi_Control}]/gu, '')
    .replace(/ +/g, ' ').trim();
}

/** @param {string} text */
const visible = (text) => /[^\s\p{M}\p{Default_Ignorable_Code_Point}]/u.test(text);

/** @param {string} preset @param {unknown} value */
function normalized(preset, value) {
  const result = normalizeFieldValue(preset, value);
  if (result.ok && typeof result.value === 'string') return result.value;
}

/** @param {unknown[]} list @param {string | symbol} key */
function isIndex(list, key) {
  return typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < list.length;
}

/** @param {unknown} options */
function readChoices(options) {
  const list = Array.isArray(options);
  if (!list && !isDataRecord(options)) throw new FieldFormatError('config.options', 'expected a list or label record');
  const error = 'expected unique nonempty choice IDs with visible labels';
  const keys = Reflect.ownKeys(options);
  if (list && keys.length !== options.length + 1) throw new FieldFormatError('config.options', error);
  /** @type {Map<string, string>} */ const choices = new Map();
  for (const key of keys) {
    if (list && key === 'length') continue;
    if (list && !isIndex(options, key)) throw new FieldFormatError('config.options', error);
    const label = typeof key === 'string' ? own(options, key) : undefined;
    const id = list ? label : key;
    if (typeof id !== 'string' || typeof label !== 'string' || !visible(clean(id))
      || !visible(clean(label)) || choices.has(id)) throw new FieldFormatError('config.options', error);
    choices.set(id, label);
  }
  if (!choices.size) throw new FieldFormatError('config.options', error);
  return choices;
}

/** @param {unknown} config */
function readConfig(config) {
  if (!isDataRecord(config)) throw new FieldFormatError('config', 'expected a plain data record');
  const type = own(config, 'type');
  if (!TYPES.has(type)) throw new FieldFormatError('config.type', 'expected a supported field type');
  const keys = ['type', 'maxWidth', 'fallback'];
  if (type === 'currency') keys.push('currency');
  if (type === 'enum' || type === 'list') keys.push('options');
  for (const key of Reflect.ownKeys(config)) {
    if (typeof key !== 'string' || !keys.includes(key)) throw new FieldFormatError('config', 'unknown option');
    const prop = Object.getOwnPropertyDescriptor(config, key);
    if (!prop.enumerable || !Object.hasOwn(prop, 'value')) {
      throw new FieldFormatError(`config.${key}`, 'expected an enumerable data property');
    }
  }
  const fallback = own(config, 'fallback'), maxWidth = own(config, 'maxWidth');
  const currency = own(config, 'currency'), options = own(config, 'options');
  if (fallback !== undefined && typeof fallback !== 'string') {
    throw new FieldFormatError('config.fallback', 'expected a string');
  }
  if (maxWidth !== undefined && (!Number.isSafeInteger(maxWidth) || maxWidth < 0)) {
    throw new FieldFormatError('config.maxWidth', 'expected a nonnegative safe integer');
  }
  const zero = typeof currency === 'string' && /^[A-Za-z]{3}$/.test(currency) && normalized('money', `${currency} 0`);
  if (currency !== undefined && !zero) throw new FieldFormatError('config.currency', 'expected a supported code');
  const choices = type === 'enum' || options !== undefined ? readChoices(options) : undefined;
  return { type, fallback, maxWidth, zero, choices };
}

/** @param {unknown} value @param {Surface} surface */
function dateText(value, surface) {
  const iso = normalized('date', value);
  if (!iso || surface === 'tui') return iso;
  const [year, month, day] = iso.split('-');
  const name = MONTHS[Number(month) - 1];
  return surface === 'email' ? `${Number(day)} ${name} ${year}` : `${name} ${Number(day)}, ${year}`;
}

/** Expand the number's shortest round-trip decimal into sign, whole digits and fraction. @param {number} value */
function decimalParts(value) {
  const [decimal, exponent = '0'] = String(Math.abs(value)).split('e');
  const [whole, fraction = ''] = decimal.split('.');
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  const integral = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0');
  const fractional = point < 0 ? '0'.repeat(-point) + digits : digits.slice(point);
  return [value < 0 ? '-' : '', integral, fractional];
}

/** @param {string} whole */
function grouped(whole) {
  const first = whole.length % 3 || 3;
  return whole.slice(0, first) + whole.slice(first).replace(/\d{3}/g, ',$&');
}

/** @param {string[]} parts @param {Surface} surface */
function showDecimal([sign, whole, fraction], surface) {
  const integral = surface === 'tui' ? whole : grouped(whole);
  return sign + integral + (fraction ? '.' + fraction : '');
}

/** Round numeric money to the currency's minor unit, with decimal ties away from zero.
 * @param {number} value @param {string} sample
 */
function roundMoney(value, sample) {
  const scale = sample.split('.')[1]?.length ?? 0;
  const [sign, whole, fraction] = decimalParts(value);
  let units = whole + fraction.slice(0, scale).padEnd(scale, '0');
  if (fraction[scale] >= '5') units = String(BigInt(units) + 1n).padStart(scale + 1, '0');
  const point = units.length - scale;
  return [/[1-9]/.test(units) ? sign : '', units.slice(0, point), units.slice(point)];
}

/** @param {unknown} value @param {string | false | undefined} zero @param {Surface} surface */
function currencyText(value, zero, surface) {
  const [code, sample] = zero ? zero.split(' ') : [];
  if (typeof value === 'number' && Number.isFinite(value) && code) {
    return `${code} ${showDecimal(roundMoney(value, sample), surface)}`;
  }
  const money = normalized('money', value);
  if (!money) return;
  const [currency, amount] = money.split(' ');
  if (code && code !== currency) return;
  const [whole, fraction] = amount.split('.');
  const parts = whole.startsWith('-') ? ['-', whole.slice(1), fraction] : ['', whole, fraction];
  return `${currency} ${showDecimal(parts, surface)}`;
}

/** @param {unknown} value */
function urlText(value) {
  if (typeof value !== 'string' || /[\s\\\p{Cc}\p{Cf}]|%(?![0-9a-fA-F]{2})/u.test(value)) return;
  if (/^(?:\/(?!\/)|[#?]|\.\.?\/)/.test(value)) return value;
  return normalized('url', value);
}

/** @param {unknown} value @param {Map<string, string> | undefined} choices */
function choiceText(value, choices) {
  if (typeof value === 'string') return choices ? choices.get(value) : value;
}

/** @param {unknown} value @param {Map<string, string> | undefined} choices @param {Surface} surface */
function listText(value, choices, surface) {
  if (!Array.isArray(value)) return;
  const parts = [];
  for (let index = 0; index < value.length; index++) {
    const label = clean(choiceText(own(value, index), choices) ?? '');
    if (!visible(label)) return;
    parts.push(label);
  }
  return parts.join(surface === 'tui' ? '; ' : ', ');
}

/** Blocks are separated by spaces. Inline runs retain their original spacing. @param {unknown} value */
export function richText(value) {
  /** @type {{ node: unknown, leave?: boolean, blocks?: boolean }[]} */ const stack = [{ node: value }];
  const ancestors = new Set();
  const parts = [];
  while (stack.length) {
    const { node, leave, blocks } = stack.pop();
    if (typeof node === 'string') parts.push(node);
    else if (leave) ancestors.delete(node);
    else if (node !== null && typeof node === 'object' && !ancestors.has(node)) {
      ancestors.add(node);
      stack.push({ node, leave: true });
      if (Array.isArray(node)) {
        for (const key of Object.keys(node).reverse()) {
          if (!isIndex(node, key)) continue;
          if (blocks) stack.push({ node: ' ' });
          stack.push({ node: own(node, key) });
        }
      } else {
        const children = own(node, 'blocks');
        const text = own(node, 'heading') ?? own(node, 'text') ?? own(node, 'content') ?? own(node, 'inline')
          ?? own(node, 'runs') ?? own(node, 'children');
        stack.push(Array.isArray(children) ? { node: children, blocks: true } : { node: text });
      }
    }
  }
  return parts.join('');
}

/** @param {string} text @param {number | undefined} width @param {Surface} surface */
function fit(text, width, surface) {
  if (width === 0) return '';
  if (width === undefined) return text;
  const tui = surface === 'tui';
  let used = 0, cut = 0;
  for (const { segment, index } of GRAPHEMES.segment(text)) {
    used += tui && (WIDE.test(segment) || WIDE_FORMS.test(segment) || EMOJI.test(segment)) ? 2 : 1;
    if (used > width) return text.slice(0, cut) + (tui ? '~' : '…');
    if (used < width) cut = index + segment.length;
  }
  return text;
}

/** @param {unknown} value @param {ReturnType<typeof readConfig>} config @param {Surface} surface */
function display(value, { type, zero, choices }, surface) {
  switch (type) {
    case 'date': return dateText(value, surface);
    case 'number':
      if (typeof value === 'number' && Number.isFinite(value)) return showDecimal(decimalParts(value), surface);
      return;
    case 'currency': return currencyText(value, zero, surface);
    case 'boolean':
      if (typeof value === 'boolean') return surface === 'tui' ? String(value) : value ? 'Yes' : 'No';
      return;
    case 'url': return urlText(value);
    case 'email': return normalized('email', value);
    case 'enum': return choiceText(value, choices);
    case 'list': return listText(value, choices, surface);
    case 'rich-text':
    case 'portableDoc': return richText(value);
  }
}

/**
 * Format a stored field as single-line display text. Invalid or empty values use the fallback.
 * An optional maxWidth counts graphemes on Web and Email and estimated terminal cells on TUI.
 * Render the result as plain text. A currency code enables numeric amounts. Canonical money strings carry a code.
 * Lists contain ordered choice IDs or strings.
 * @param {unknown} value @param {FieldFormat} config @param {Surface} [surface]
 */
export function formatFieldValue(value, config, surface = 'web') {
  if (!SURFACES.has(surface)) throw new FieldFormatError('surface', 'expected web, email or tui');
  const format = readConfig(config);
  const text = clean(display(value, format, surface) ?? '');
  const displayText = visible(text) ? text : clean(format.fallback ?? (surface === 'tui' ? '-' : '—'));
  return fit(visible(displayText) ? displayText : '', format.maxWidth, surface);
}
