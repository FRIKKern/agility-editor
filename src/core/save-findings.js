// What Barkpark found wrong with a page, in the author's words: which field, why, and what to do. The server's own
// words never reach the page: a message starts with a raw path. Only a finding's code, path and limit are read, as
// untrusted data. A code picks one of the sentences here, a path only looks up a name in the page the author sent, and
// a limit must be a whole number. Anything else gets a plain sentence.
import { blockName } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { shortLabel, withoutStop } from '../model/short-label.js';

/** @typedef {{ sections: unknown[], fields: unknown[], values: Record<string, unknown> }} SentPage */
/** `text` is ready to show, one line a problem. `blocks` are the ones on the canvas that can be gone to.
 * @typedef {{ text: string, blocks: { id: string, name: string }[] }} ToFix */
/** @typedef {{ subject: string, here: boolean, id?: string, name?: string, kind?: boolean }} Place */

const SHOWN = 3;
const READ = 200;
const MAX_PATH = 500;
/** Counting what a reader sees as one character is slow on a huge text. */
const MAX_COUNTED = 100_000;
const ELSEWHERE = ' where the page’s other fields are edited';
// Control characters, and marks that turn the reading direction of the words after them.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;

/** @param {Record<string, string>} names */
const table = (names) => new Map(Object.entries(names));
const PAGE = table({ title: 'The page’s title', slug: 'The page’s web address',
  description: 'The page’s description' });
const PARTS = table({ text: 'text', content: 'text', body: 'text', quote: 'text', heading: 'heading', title: 'title',
  label: 'label', alt: 'image description', caption: 'caption', src: 'image', href: 'link',
  attribution: 'attribution', items: 'list' });

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value @param {string} key */
const own = (value, key) => value !== null && typeof value === 'object' && Object.hasOwn(value, key)
  ? /** @type {Record<string, unknown>} */ (value)[key] : undefined;
/** @param {unknown} value */
const words = (value) => typeof value === 'string' ? shortLabel(value.slice(0, 1000).replace(HIDDEN, ' ')).trim() : '';

/** @param {unknown} path @returns {string[]} */
function segments(path) {
  if (typeof path !== 'string' || path.length > MAX_PATH || !path.startsWith('/')) return [];
  return path.slice(1).split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** @param {unknown} block @param {SentPage} page */
function nameOf(block, page) {
  const type = typeName(own(block, 'type'));
  const fields = /** @type {import('../model/bound-display.js').FieldTitles} */ (page.fields);
  const name = withoutStop(words(blockName(block, page.values, fields)));
  return name && name !== type ? `${type} “${name}”` : type;
}

/** @param {unknown} block @param {SentPage} page */
function onCanvas(block, page) {
  const id = own(block, 'id');
  return { name: nameOf(block, page), here: true, id: typeof id === 'string' ? id : undefined };
}

/** @param {string[]} path @param {SentPage} page @returns {Place} */
function placeOf(path, page) {
  const [top, at, list, index, ...rest] = path;
  const blocks = own(page.sections[0], 'blocks');
  const canvas = Array.isArray(blocks) ? blocks : [];
  if (top === 'sections') {
    if (at === undefined) return { subject: 'This page’s content', here: true };
    if (at !== '0') return { subject: 'A section that isn’t shown here', here: false };
    if (list === 'title') return { subject: 'The section’s title', here: false };
    const block = list === 'blocks' && index !== undefined ? own(canvas, index) : undefined;
    if (!isRecord(block)) return { subject: 'A field on this page', here: true };
    const found = onCanvas(block, page);
    if (!rest.length) return { ...found, subject: found.name };
    if (rest.length === 1 && rest[0] === 'type') return { ...found, subject: found.name, kind: true };
    const part = PARTS.get(rest[0]);
    return { ...found, subject: part ? `${found.name}: the ${part}` : `A part of ${found.name}` };
  }
  if (top === 'values' && at !== undefined) {
    // A field named author.name is kept as { author: { name } }, so its path may be longer than its name.
    /** @type {unknown} */ let field;
    /** @type {unknown} */ let block;
    for (let end = path.length; end > 1 && !field && !block; end -= 1) {
      const name = path.slice(1, end).join('.');
      field = page.fields.find((item) => own(item, 'name') === name);
      // The words of a field are written in the block that shows it.
      block = canvas.find((item) => own(own(item, 'binding'), 'field') === name);
    }
    const title = words(own(field, 'title'));
    const subject = title ? `The field “${title}”` : 'A field on this page';
    return block ? { ...onCanvas(block, page), subject } : { subject, here: false };
  }
  return { subject: (at === undefined || top === 'slug') && PAGE.get(top) || 'A field on this page', here: false };
}

/** How many characters the text at `path` has, counted as Barkpark counts them, or undefined when it is no text.
 * @param {string[]} path @param {SentPage} page */
function lengthAt(path, page) {
  /** @type {unknown} */ let value = page;
  for (const part of path) value = own(value, part);
  if (typeof value !== 'string') return undefined;
  if (value.length > MAX_COUNTED) return value.length;
  let count = 0;
  for (const _ of new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(value)) count += 1;
  return count;
}

/** @param {unknown} value */
const limit = (value) => Number.isSafeInteger(value) && /** @type {number} */ (value) >= 0
  ? /** @type {number} */ (value) : undefined;

/** @param {unknown} finding @param {SentPage} page @returns {Place & { text: string }} */
function wordsFor(finding, page) {
  const path = segments(own(finding, 'path'));
  const place = placeOf(path, page);
  const { subject, here, kind } = place;
  const where = here ? '' : ELSEWHERE;
  const code = own(finding, 'code'), params = own(finding, 'params');
  const max = limit(own(params, 'max')), min = limit(own(params, 'min'));
  const say = (/** @type {string} */ what, /** @type {string} */ todo) =>
    ({ ...place, text: `${subject} ${what}. ${todo}${where}.` });
  const letters = (/** @type {number} */ count) => `${count} character${count === 1 ? '' : 's'}`;
  if (code === 'required') {
    return kind ? { ...place, text: `${subject} doesn’t say what kind of block it is. `
      + 'Put its words in a new block, then delete this one.' } : say('is missing', 'Fill it in');
  }
  if (code === 'string_too_long' && max !== undefined) {
    const now = lengthAt(path, page);
    return say(`can be at most ${letters(max)}${now !== undefined && now > max ? `, now ${now}` : ''}`, 'Shorten it');
  }
  if (code === 'string_too_short' && min !== undefined) {
    const now = lengthAt(path, page);
    return say(`needs at least ${letters(min)}${now !== undefined && now < min ? `, now ${now}` : ''}`,
      'Make it longer');
  }
  if (code === 'expected_list') return say('is in a form Barkpark can’t use', 'Change it');
  return say('didn’t pass Barkpark’s check', 'Look it over');
}

/** The reasons a server without `findings` gives as sentences in `details`, read back as a code and a limit. */
const REASONS = /** @type {[RegExp, string, string?][]} */ ([
  [/^Required$/, 'required'], [/^expected a list$/, 'expected_list'],
  [/^Must be at most (\d{1,15}) characters?$/, 'string_too_long', 'max'],
  [/^Must be at least (\d{1,15}) characters?$/, 'string_too_short', 'min'],
]);

/** @param {string} field @param {unknown} detail "/sections/0/title: Must be at most 80 characters", or a reason */
function fromDetail(field, detail) {
  const text = typeof detail === 'string' ? detail.slice(0, 2 * MAX_PATH) : '';
  const nested = /^(\/\S+): (.*)$/.exec(text);
  const path = nested ? nested[1] : `/${field}`, reason = nested ? nested[2] : text;
  for (const [pattern, code, param] of REASONS) {
    const found = pattern.exec(reason);
    if (found) return { code, path, params: param ? { [param]: Number(found[1]) } : {} };
  }
  return { path };
}

/** The findings of a refusal, from a save or a publish: its `findings`, else what its `details` say.
 * @param {unknown} error @returns {unknown[]} */
export function findingsOf(error) {
  const findings = own(error, 'findings'), details = own(error, 'details');
  if (Array.isArray(findings) && findings.length) return findings;
  if (!isRecord(details)) return [];
  return Object.entries(details).slice(0, READ).flatMap(([field, list]) =>
    Array.isArray(list) ? list.slice(0, READ).map((detail) => fromDetail(field, detail)) : []);
}

/** What to fix, at most three problems and then how many more, or null when no finding can be read.
 * @param {unknown} findings @param {SentPage} page @returns {ToFix | null} */
export function toFix(findings, page) {
  if (!Array.isArray(findings)) return null;
  /** @type {Map<string, Place>} */ const problems = new Map();
  for (const finding of findings.slice(0, READ)) {
    if (!isRecord(finding)) continue;
    const { text, ...place } = wordsFor(finding, page);
    if (!problems.has(text)) problems.set(text, place);
  }
  if (!problems.size) return null;
  const shown = [...problems].slice(0, SHOWN);
  const more = problems.size - shown.length + Math.max(0, findings.length - READ);
  /** @type {ToFix['blocks']} */ const blocks = [];
  for (const [, { id, name }] of shown) {
    if (id !== undefined && name && !blocks.some((block) => block.id === id)) blocks.push({ id, name });
  }
  const lines = shown.map(([text]) => text);
  if (more) lines.push(`…and ${more} more.`);
  return { text: lines.join('\n'), blocks };
}
