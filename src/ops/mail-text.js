import { isRecord } from '../model/binding.js';
import { escape } from './mail-markup.js';

/** Content mail cannot carry. The renderer lists it per row and refuses the whole message. */
export class MailRenderRefusal extends TypeError {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** @param {string} code @param {string} message @returns {never} */
export function refuse(code, message) {
  throw new MailRenderRefusal(code, message);
}

/** @param {unknown} value @returns {string} */
export function plain(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return value.map(plain).join('');
  if (isRecord(value)) {
    if (Array.isArray(value.blocks)) return value.blocks.map(plain).join('\n');
    if (value.text !== undefined || value.content !== undefined) return plain(value.text ?? value.content);
  }
  return refuse('mail-text', 'expected plain text or text-bearing content');
}

/** @param {unknown} value @param {string} [style] */
export const paragraph = (value, style = '') => `<p${style} dir="auto">${escape(plain(value))}</p>`;
/** @param {unknown} value */
export const optionalParagraph = (value) => value == null ? '' : paragraph(value);
