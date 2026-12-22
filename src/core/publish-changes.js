// What a publish changes for readers, in the author's words: one line for each thing, with the words before and after.
// It compares two whole stored pages and leaves nothing out: a key it doesn't know is named from its own path, and
// null, nothing and an empty text are different things. Order in a list counts, order of keys doesn't.
import { blockName } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { migrateSection } from '../model/migrate-section.js';
import { shortLabel, withoutStop } from '../model/short-label.js';

/** @typedef {{ title: string | null, content: Record<string, unknown> }} Version */
/** `what` names it. `from` and `to` are its words, '' for none. When something `changed` and they are the same, it is
 * something without words, such as formatting or a layout. `stored`: Barkpark keeps it in another form, and readers see
 * the same. `block` is one on the canvas, in the first section.
 * @typedef {{ kind: 'added' | 'removed' | 'changed' | 'moved' | 'stored', what: string, from: string, to: string,
 *   path: string, block?: string }} Change */
/** @typedef {{ what: string, path: string, block?: string }} Place */

const own = (/** @type {any} */ value, /** @type {string} */ key) => Object.hasOwn(value, key);
const isRecord = (/** @type {any} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const NAMES = new Map(Object.entries({ title: 'The page’s title', slug: 'The page’s web address',
  description: 'The page’s description', sections: 'The page’s sections', fields: 'The page’s fields',
  values: 'What the fields hold', seo: 'Search settings' }));
const PARTS = new Map(Object.entries({ text: 'text', content: 'text', body: 'text', quote: 'text', heading: 'heading',
  title: 'title', label: 'label', alt: 'image description', caption: 'caption', src: 'image', href: 'link',
  attribution: 'attribution', items: 'list', type: 'kind', layout: 'layout',
  binding: 'field it is filled from' }));
/** Where a site reads nothing, null and empty as the same (PAGE_QUERY in page-shape.js). */
const READ_ALIKE = new Set(['/sections', '/fields', '/values']);
/** Names and measures, which say nothing to a reader. */
const SILENT = new Set(['id', '_id', '_key', '_type', 'type', 'layout', 'binding']);

/** 'metaTitle' as 'meta title'. @param {string} key */
const spaced = (key) => key.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase() || key;
const lower = (/** @type {string} */ text) => /^(?:The|Section) /.test(text)
  ? text.charAt(0).toLowerCase() + text.slice(1) : text;
const upper = (/** @type {string} */ text) => text.charAt(0).toUpperCase() + text.slice(1);

/** @param {any} a @param {any} b @returns {boolean} */
function sameStoredData(a, b) {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) =>
    sameStoredData(item, b[i]));
  if (!isRecord(a)) return a === b;
  const keys = Object.keys(a);
  return isRecord(b) && keys.length === Object.keys(b).length
    && keys.every((key) => own(b, key) && sameStoredData(a[key], b[key]));
}

/** Where a piece of text goes, or ''. @param {any} item */
function linkOf(item) {
  const mark = Array.isArray(item.marks) ? item.marks.find((/** @type {any} */ one) => one?.type === 'link') : null;
  const href = mark?.href ?? mark?.attrs?.href;
  return typeof href === 'string' && href ? ` (${href})` : '';
}
/** Every word in a value, in order. @param {any} value @returns {string} */
export function wordsIn(value) {
  if (typeof value === 'string') return value.startsWith('data:') ? 'a file kept in the page' : value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (value === null || value === undefined) return '';
  // The pieces of one line of text belong together. Everything else is set apart.
  const pieces = Array.isArray(value) && value.every((item) => isRecord(item) && item.type === 'text');
  if (pieces) return value.map((/** @type {any} */ item) => wordsIn(item.value ?? item.text) + linkOf(item)).join('');
  const parts = Array.isArray(value) ? value.map(wordsIn)
    : Object.keys(value).filter((key) => !SILENT.has(key)).map((key) => wordsIn(value[key]));
  return parts.filter((part) => part.trim()).join(' · ');
}

/** The ids of a list whose items all have one of their own, or null. @param {any} list @returns {string[] | null} */
function idsOf(list) {
  if (!Array.isArray(list) || !list.length) return Array.isArray(list) ? [] : null;
  const ids = list.map((item) => isRecord(item) ? item.id ?? item._key : undefined);
  return ids.every((id) => typeof id === 'string' && id) && new Set(ids).size === ids.length ? ids : null;
}

/** @param {any} section */
function readSection(section) {
  try { return migrateSection(section).section; } catch { return section; }
}

/** Everything that differs between what readers have (`before`, null for a page that was never published) and what
 * they would get. Empty only when the two are the same. @param {Version | null} before @param {Version} after
 * @returns {Change[]} */
export function publishChanges(before, after) {
  /** @type {Change[]} */ const out = [];
  const was = before?.content ?? {}, now = after.content;

  /** @param {Place} place @param {any} from @param {any} to @param {boolean} had @param {boolean} has */
  function put({ what, path, block }, from, to, had, has) {
    const a = had ? wordsIn(from) : '', b = has ? wordsIn(to) : '';
    const same = READ_ALIKE.has(path) && [from, to].every((value) => value == null || !Object.keys(value).length);
    const kind = same ? 'stored' : !had ? 'added' : !has ? 'removed' : 'changed';
    out.push({ kind, what, from: a, to: b, path, ...(block === undefined ? {} : { block }) });
  }
  /** @param {any} a @param {any} b @param {(key: string) => Place & { whole?: boolean }} placeOf
   * @param {string[]} [skip] */
  function keys(a, b, placeOf, skip = []) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (skip.includes(key)) continue;
      const had = own(a, key), has = own(b, key);
      if (had && has && sameStoredData(a[key], b[key])) continue;
      const { whole, ...place } = placeOf(key);
      if (!whole && had && has) values(place, a[key], b[key]);
      else put(place, a[key], b[key], had, has);
    }
  }
  /** Two values that differ, down to the smallest part that can be named. @param {Place} place @param {any} a
   * @param {any} b */
  function values(place, a, b) {
    const text = (/** @type {any} */ value) => Array.isArray(value) && value.some((item) => isRecord(item)
      && (item.type === 'text' || Array.isArray(item.content)));
    if (isRecord(a) && isRecord(b) && !text(a.blocks) && !text(b.blocks)) {
      return keys(a, b, (key) => ({ ...place, what: `${place.what}, ${spaced(key)}`, path: `${place.path}/${key}` }));
    }
    put(place, a, b, true, true);
  }
  /** Items that are known by their ids: added, removed, moved, and `each` for one that differs.
   * @param {any[]} a @param {any[]} b @param {(item: any, id: string) => Place} placeOf @param {Place} order
   * @param {(place: Place, a: any, b: any) => void} each @returns {boolean} false when they have no ids */
  function items(a, b, placeOf, order, each) {
    const before = idsOf(a), after = idsOf(b);
    if (!before || !after) return false;
    after.forEach((id, i) => {
      const at = before.indexOf(id), place = placeOf(b[i], id);
      if (at < 0) put(place, undefined, b[i], false, true);
      else if (!sameStoredData(a[at], b[i])) each(place, a[at], b[i]);
    });
    before.forEach((id, i) => { if (!after.includes(id)) put(placeOf(a[i], id), a[i], undefined, true, false); });
    const kept = after.filter((id) => before.includes(id));
    if (!sameStoredData(before.filter((id) => after.includes(id)), kept)) {
      out.push({ ...order, kind: 'moved', from: '', to: '' });
    }
    return true;
  }

  /** @param {any} block @param {Version | null} page */
  function nameOf(block, page) {
    const { values: held, fields } = /** @type {any} */ (page?.content ?? {});
    const type = typeName(block?.type);
    const name = withoutStop(blockName(block, isRecord(held) ? held : {}, Array.isArray(fields) ? fields : []));
    return name && name !== type ? `${type} “${name}”` : type;
  }
  /** What differs in one section. @param {Place} place @param {any} a @param {any} b */
  function section(place, a, b) {
    const [from, to] = [a, b].map(readSection);
    if (sameStoredData(from, to)) return void out.push({ ...place, kind: 'stored', from: '', to: '' });
    const first = /** @type {any} */ (now.sections)[0] === b, at = place.path;
    const block = (/** @type {any} */ item, /** @type {string} */ id) => {
      const here = to.blocks.includes(item);
      const what = nameOf(item, here ? after : before) + (first ? '' : ` in ${lower(place.what)}`);
      return { what, path: `${at}/blocks/${id}`, ...(first && here ? { block: id } : {}) };
    };
    const order = { what: `The order of the blocks in ${lower(place.what)}`, path: `${at}/blocks` };
    const apart = items(from.blocks, to.blocks, block, order, (spot, one, two) =>
      keys(one, two, (key) => ({ ...spot, what: `${spot.what}: ${PARTS.has(key) ? `the ${PARTS.get(key)}`
        : spaced(key)}`, path: `${spot.path}/${key}` })));
    keys(from, to, (key) => ({ what: `${place.what}: ${PARTS.has(key) ? `the ${PARTS.get(key)}` : spaced(key)}`,
      path: `${at}/${key}`, whole: key === 'layout' }), apart ? ['blocks'] : []);
  }

  if ((before ? before.title : null) !== after.title) {
    put({ what: NAMES.get('title'), path: '/title' }, before?.title, after.title, before?.title != null,
      after.title !== null);
  }
  const lists = /** @type {any[]} */ ([was.sections, now.sections]);
  const [had, has] = lists.map((list) => list ?? []);
  const sections = lists.some(Array.isArray) && items(had, has, (item, id) => {
    const title = typeof item.title === 'string' ? shortLabel(item.title).trim() : '';
    const at = (has.includes(item) ? has : had).indexOf(item) + 1;
    return { what: title ? `The section “${title}”` : `Section ${at}`, path: `/sections/${id}` };
  }, { what: 'The order of the sections', path: '/sections' }, section);
  // A list that was missing and is now empty, or the other way, is a difference too.
  const both = own(was, 'sections') === own(now, 'sections') && lists.every(Array.isArray);
  const done = sections && (both || out.some(({ path }) => path.startsWith('/sections')));
  const apart = isRecord(was.values) && isRecord(now.values);
  if (apart) {
    keys(was.values, now.values, (name) => {
      const list = Array.isArray(now.fields) ? now.fields : [];
      const title = list.find((/** @type {any} */ field) => field?.name === name)?.title;
      return { what: `The field “${typeof title === 'string' && title ? shortLabel(title) : upper(spaced(name))}”`,
        path: `/values/${name}` };
    });
  }
  keys(was, now, (key) => ({ what: NAMES.get(key) ?? upper(spaced(key)), path: `/${key}` }),
    [...(done ? ['sections'] : []), ...(apart ? ['values'] : [])]);
  return out;
}
