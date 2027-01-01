// A third party's composition is read as own data before admission: no getter, inherited key, hole or proxy trap
// gets past, and built-ins replaced after load change nothing here.
import { formQuestions } from '../model/form-words.js';
import { admitComposition } from './composition-admission.js';

/** @typedef {import('./composition-admission.js').Member} Member */
/** @typedef {import('./composition-admission.js').Admission} Admission */

const { apply, construct, defineProperty, getOwnPropertyDescriptor: describe, getPrototypeOf, ownKeys } = Reflect;
const { isArray } = Array, { isFinite, isSafeInteger } = Number, SavedSet = Set, SavedTypeError = TypeError;
const find = Array.prototype.find, exec = RegExp.prototype.exec;
const ARRAY = Array.prototype, OBJECT = Object.prototype, { push } = ARRAY;
const { add: setAdd, delete: setDelete, has: setHas } = Set.prototype;
const PLAIN = 'expected acyclic JSON data', DENSE = 'expected a dense list';

export const FORM_PROMPT = 'Your response';
// Alt-drag adds -copy, -copy-2, ... to the block id each time and keeps the question ids.
const FORM_ID = /^(form-group-form-[1-9]\d*)(?:-copy(?:-[2-9]|-[1-9]\d+)?)*$/;
/** Only a Form group's own minted response, on a snapshot. @param {Record<string, unknown>} form */
export function starterQuestion(form) {
  const origin = typeof form.id === 'string' && apply(exec, FORM_ID, [form.id])?.[1];
  if (!origin) return;
  return apply(find, formQuestions(form), [({ question: q }) =>
    q.type === 'text' && q.prompt === FORM_PROMPT && typeof q.id === 'string'
    && apply(exec, /^(.+)-response-[1-9]\d*$/, [q.id])?.[1] === origin]);
}

/** The ids in use, built-ins first; a third-party composition may not take one. @type {string[]} */
const IDS = [];
/** The same ids, asked through Set methods taken at load. */
const TAKEN = /** @type {Set<string>} */ (construct(SavedSet, []));

/** A figure over its label, 7 tracks wide. @param {string} key @param {string} title @param {number} col
 * @returns {Member} */
const metric = (key, title, col) => ({
  key, block: { type: 'callout', tone: 'metric', title, text: 'Say what this figure counts' },
  wide: [1, col, 2, col + 7],
});

/** One block, one row, `cols` tracks wide from the page's left edge; its words say what to write.
 * @param {string} id @param {string} title @param {Member['block']} block @param {number} cols */
const basic = (id, title, block, cols) =>
  composition(id, title, 'normal', [{ key: 'block', block, wide: [1, 1, 2, cols + 1] }], 'basics');

// An Optional field (a caption, a callout title, an attribution) starts empty: words left in it would publish.
/** Parts side by side, `span` tracks each: a place for a picture, a heading and a text in every column. The words are
 * the basics' own, so Check page counts what the author hasn't filled in. In an article + Block fits the columns to
 * the text (chrome/article-rows.js). @param {string} id @param {string} title @param {number} span
 * @param {string[]} keys */
const columns = (id, title, span, keys) => composition(id, title, 'normal', keys.flatMap((key, at) => {
  const part = (/** @type {string} */ name, /** @type {Member['block']} */ block, /** @type {number} */ row) => (
    /** @type {Member} */ ({ key: `${key}-${name}`, block, wide: [row, 1 + at * span, row + 1, 1 + (at + 1) * span] }));
  return [part('picture', { type: 'figure', caption: '' }, 1),
    part('heading', { type: 'heading', heading: 'Write a heading', level: 2 }, 2),
    part('text', { type: 'paragraph', text: 'Write a paragraph.' }, 3)];
}));

// Picker order: the one-block basics, then two and three columns, then the layouts. One row per block;
// content grows it. A block across several rows leaves a spare row only it covers, which takes its extra height on
// /live and keeps the others together.
export const COMPOSITIONS = [
  basic('heading', 'Heading', { type: 'heading', heading: 'Write a heading', level: 2 }, 20),
  basic('paragraph', 'Paragraph', { type: 'paragraph', text: 'Write a paragraph.' }, 16),
  basic('image', 'Image', { type: 'figure', caption: '' }, 11),
  basic('quote', 'Quote', { type: 'quote', text: 'Add a quotation', attribution: '' }, 16),
  basic('action', 'Action', { type: 'action', label: 'Name this link', href: 'https://example.com/' }, 8),
  columns('two-columns', 'Two columns', 8, ['first', 'second']),
  columns('three-columns', 'Three columns', 6, ['first', 'second', 'third']),
  // A Hero is the page's lead: its parts' tone draws them so (block-words.js). Its title is the level-1 heading when
  // it comes first; below another heading it is inserted at level 2 (block-templates.js), so the outline stays true.
  composition('hero', 'Hero', 'high', [
    { key: 'title', block: { type: 'heading', heading: 'Introduce your page', level: 1, tone: 'lead' },
      wide: [1, 1, 2, 21] },
    { key: 'intro', block: { type: 'paragraph', text: 'Explain what readers will find here.', tone: 'lead' },
      wide: [2, 1, 3, 17] },
    { key: 'action', block: { type: 'action', label: 'Name this link', href: 'https://example.com/', tone: 'lead' },
      wide: [3, 1, 4, 9] },
  ]),
  composition('split-feature', 'Split feature', 'normal', [
    { key: 'title', block: { type: 'heading', heading: 'Feature title', level: 2 }, wide: [1, 1, 2, 11] },
    { key: 'detail', block: { type: 'paragraph', text: 'Describe the feature.' }, wide: [2, 1, 3, 11] },
    { key: 'media', block: { type: 'figure', caption: '' }, wide: [1, 12, 4, 23] },
  ]),
  composition('callout-card', 'Callout card', 'normal', [
    { key: 'message', block: { type: 'callout', title: '', text: 'Add a key detail.' }, wide: [1, 1, 2, 15] },
  ]),
  composition('metric-strip', 'Metric strip', 'normal', [
    metric('first', '00%', 1),
    metric('second', '0 min', 8),
    metric('third', '00', 15),
  ]),
  composition('list', 'List', 'normal', [
    { key: 'items', block: { type: 'list', items: ['First point', 'Second point', 'Third point'] },
      wide: [1, 1, 2, 15] },
  ]),
  // A form names itself: its own title and intro are its words, edited in place like any block's.
  composition('form-group', 'Form group', 'normal', [
    { key: 'form', block: { type: 'form', kind: 'questionnaire', title: 'Form title', intro: 'Add form instructions.' },
      wide: [1, 1, 2, 17] },
  ]),
];

/** Built-ins are admitted like any composition, by the same door and every rule (composition-admission.js); one that
 * fails stops the editor loading. Their links are plain, so they pass where URL is missing (page-url.js canParseHttp).
 * @param {string} id @param {string} title @param {'normal' | 'high'} priority
 * @param {Member[]} members @param {'basics' | 'layouts'} [group]
 */
function composition(id, title, priority, members, group = 'layouts') {
  const result = admitComposition({ id, title, priority, group, members }, { taken: IDS });
  if (result.ok === false)
    throw construct(SavedTypeError, [`The ${id} template is refused: ${result.findings[0].message}`]);
  apply(push, IDS, [id]);
  apply(setAdd, TAKEN, [id]);
  return result.composition;
}

/** @param {string} code @param {string} path @param {string} message @returns {Admission} */
const refused = (code, path, message) =>
  ({ ok: false, reason: 'invalid-composition', findings: [{ code, path, message }] });

/** @typedef {{ seen: Set<object>, path?: string, message?: string }} Reading */

/** @param {Reading} at @param {string} path @param {string} message @returns {never} */
function refuse(at, path, message) {
  at.path = path;
  at.message = message;
  throw construct(SavedTypeError, [message]);
}

/** Defines a key past any setter. @param {object} on @param {string} key @param {unknown} value */
const put = (on, key, value) =>
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    enumerable: true, configurable: true }));
/** An own value of a list made here or by ownKeys. @param {any} list @param {number | string} index */
const item = (list, index) => describe(list, `${index}`).value;

/** An own enumerable data value, else the read is refused. @param {Reading} at @param {object} value
 * @param {string} key @param {string} path */
function field(at, value, key, path) {
  const entry = describe(value, key);
  if (entry === undefined || entry.enumerable !== true || describe(entry, 'value') === undefined)
    refuse(at, path, 'expected enumerable data properties');
  return copy(at, entry.value, `${path}.${key}`);
}

/** JSON data in its own keys and order; a proxy's traps run only here, and what one throws is never touched.
 * @param {Reading} at @param {unknown} value @param {string} path @returns {any} */
function copy(at, value, path) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && isFinite(value)) return value === 0 ? 0 : value;
  if (typeof value !== 'object') refuse(at, path, PLAIN);
  const list = isArray(value), proto = getPrototypeOf(value);
  if ((list ? proto !== ARRAY : proto !== OBJECT && proto !== null) || apply(setHas, at.seen, [value]))
    refuse(at, path, PLAIN);
  const keys = ownKeys(value), count = describe(keys, 'length').value;
  for (let index = 0; index < count; index++)
    if (typeof item(keys, index) !== 'string') refuse(at, path, 'expected string keys');
  const length = list ? describe(value, 'length')?.value : 0;
  if (list && (!isSafeInteger(length) || length < 0 || length > 2 ** 32 - 1 || count !== length + 1))
    refuse(at, path, DENSE);
  for (let index = 0; list && index < count; index++) {
    const key = item(keys, index), n = +key;
    if (key !== 'length' && !(isSafeInteger(n) && n >= 0 && n < length && key === `${n}`)) refuse(at, path, DENSE);
  }
  apply(setAdd, at.seen, [value]);
  const out = list ? [] : { __proto__: null };
  for (let index = 0; index < (list ? length : count); index++) {
    const key = list ? `${index}` : item(keys, index);
    put(out, key, field(at, value, key, path));
  }
  apply(setDelete, at.seen, [value]);
  return out;
}

/** @param {unknown} value @returns {value is Record<string, any>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isArray(value);

/** Sets each key a record lacks, so no inherited value stands in. @param {unknown} record
 * @param {Record<string, unknown>} defaults */
function fill(record, defaults) {
  const keys = ownKeys(defaults), count = describe(keys, 'length').value;
  for (let index = 0; isRecord(record) && index < count; index++)
    if (describe(record, item(keys, index)) === undefined) put(record, item(keys, index), defaults[item(keys, index)]);
}

/** The door for a third-party composition: admitted, it lands through instantiateTemplate like a built-in. Copied as
 * own data first, a missing field set to its default or null; a built-in's id is refused. Never throws.
 * @param {unknown} input @returns {Admission} */
export function admitBlockTemplate(input) {
  const at = /** @type {Reading} */ ({ __proto__: null, seen: construct(SavedSet, []) });
  let data;
  try {
    data = copy(at, input, 'composition');
  } catch {
    return refused('data', at.path ?? 'composition', at.message ?? 'expected plain JSON data');
  }
  fill(data, { __proto__: null, id: null, title: null, priority: 'normal', group: 'layouts', members: null });
  const members = isRecord(data) ? data.members : undefined;
  for (let index = 0; isArray(members) && index < item(members, 'length'); index++) {
    const member = item(members, index);
    fill(member, { __proto__: null, key: null, block: null, wide: null });
    if (isRecord(member)) fill(member.block, { __proto__: null, type: null });
  }
  if (isRecord(data) && typeof data.id === 'string' && apply(setHas, TAKEN, [data.id]))
    return refused('id-taken', 'composition.id', `${data.id} is already a composition`);
  try {
    return admitComposition(data, { taken: IDS });
  } catch {
    return refused('data', 'composition', 'expected plain JSON data');
  }
}
