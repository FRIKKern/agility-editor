// The words Copy my edit takes (standalone-conflict.js): what the author has changed and no save has stored, as plain
// text that can be pasted anywhere. Each block is read from what readers see of it (../canvas/page-render.js), so
// formatted words, lists and nested blocks come along, a line for each. A link has its address after it.
import { FORM_PREVIEW } from '../canvas/form.js';
import { blockHtml } from '../canvas/page-render.js';
import { liveReaderBlock } from '../model/reader-words.js';

/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {{ fields?: any, values?: Record<string, unknown> }} Fields */

const WORDS = new Set(['heading', 'title', 'text', 'content', 'body', 'alt', 'caption', 'attribution', 'items', 'slots',
  'media', 'action']);
const RICH = new Set(['href', 'blocks', 'children', 'marks', 'attrs']), LINKS = new Set(['action', 'button', 'link']);
const SIGNS = /** @type {Record<string, string>} */ ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' });
const LETTER = /[\p{L}\p{N}]/u, CUT = '\u0000';
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

/** Our own markup as lines of text. @param {string} html */
const linesOf = (html) => html
  .replace(/<img\b[^>]*?\salt="([^"]*)"[^>]*>/g, `${CUT}$1${CUT}`)
  // An address inside the page says nothing anywhere else.
  .replace(/<a\b[^>]*?\shref="([^"#][^"]*)"[^>]*>([^]*?)<\/a>/g, (_, href, words) =>
    words.trim() === href ? words : `${words.trimEnd()} (${href})${words.slice(words.trimEnd().length)}`)
  .replace(/<\/?(?:a|em|strong|span|small|i|b|code)\b[^>]*>/g, '').replace(/<br>/g, '\n').replace(/<[^>]*>/g, CUT)
  .replace(/&(lt|gt|quot|#39|amp);/g, (_, sign) => SIGNS[sign])
  // What a form says of itself, and the dash where an answer goes, aren't the author's.
  .split(CUT).map((line) => line.trim()).filter((line) => line && line !== '—' && line !== FORM_PREVIEW)
  .join('\n');

/** The words and addresses a block is stored with. `runs`: also those of its formatted text, one by one.
 * @param {any} value @param {boolean} runs @param {string} [key] @returns {string[]} */
function storedIn(value, runs, key = '') {
  if (typeof value === 'string') return value.trim() && !(key === 'href' && value[0] === '#') ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap((each) => storedIn(each, runs, key));
  if (!value || typeof value !== 'object') return [];
  const link = key === 'action' || LINKS.has(value.type);
  return Object.keys(value).filter((name) => RICH.has(name) || (link && name === 'label')
    || (runs && name === 'value') || (WORDS.has(name) && (runs || value.type !== 'text')))
    .flatMap((name) => storedIn(value[name], runs, name));
}

/** Whether `text` says `words`, not only as a part of a longer word. @param {string} text @param {string} words */
function says(text, words) {
  const [all, part] = [` ${text} `, words].map((each) => each.replace(/\s+/g, ' '));
  for (let at = all.indexOf(part); at >= 0; at = all.indexOf(part, at + 1)) {
    if (!LETTER.test(all[at - 1]) && !LETTER.test(all[at + part.length] ?? '')) return true;
  }
  return false;
}

/** A block's words, and under them what it holds that readers don't see. @param {any} block @param {Fields} page */
function wordsOf(block, { fields, values }) {
  let text = '';
  try {
    const shown = liveReaderBlock(block, fields, values);
    if (shown) text = linesOf(blockHtml(shown, fields, new Set()));
  } catch { /* A block that can't be drawn still gives the words it is stored with. */ }
  // Formatted words are lines that readers see. Only their addresses may be missing there.
  return [text, ...storedIn(block, !text).filter((words) => !says(text, words))].filter(Boolean).join('\n');
}

/** The one block that differs from the saved page, or the whole page when no single block does (a move, a delete, or
 * several edits). @param {Section | null} page @param {Section} [saved] @param {Fields} [fields] */
export function unsavedText(page, saved, fields = {}) {
  const before = new Map(saved?.blocks.map((block) => [block.id, JSON.stringify(block)]));
  const blocks = page?.blocks ?? [];
  const changed = blocks.filter((block) => before.get(block.id) !== JSON.stringify(block));
  const one = changed.length === 1 && wordsOf(changed[0], fields);
  return one || blocks.map((block) => wordsOf(block, fields)).filter(Boolean).join('\n\n');
}

/** All of it: the page's words, each changed field after its title, and each new picture's address. `picture`: one was
 * chosen from the computer, which no text can hold.
 * @param {Fields & { section: Section | null }} now @param {Draft} [saved] */
export function unsavedWords({ section, fields, values }, saved) {
  const was = new Map((saved?.fields ?? []).map((field) => [field.name, field]));
  const lines = (/** @type {any[]} */ (fields ?? [])).filter((field) => !same(field, was.get(field.name))
    || !same(values?.[field.name], saved?.values?.[field.name])).map(({ name, title }) => {
    const value = values?.[name], words = typeof value === 'object' && value
      ? wordsOf({ id: '', type: 'paragraph', content: value }, {}) : `${value ?? ''}`;
    return `${title || name}: ${words}`.trim();
  });
  const old = new Map(saved?.section.blocks.map((block) => [block.id, block.src]));
  const pictures = (section?.blocks ?? []).map((block) => block.src !== old.get(block.id) && block.src).filter(Boolean);
  const text = !lines.length || !same(section, saved?.section)
    ? unsavedText(section, saved?.section, { fields, values }) : '';
  const file = (/** @type {unknown} */ src) => /^data:/i.test(String(src));
  return { text: [text, ...pictures.filter((src) => !file(src)), lines.join('\n')].filter(Boolean).join('\n\n'),
    picture: pictures.some(file) };
}
