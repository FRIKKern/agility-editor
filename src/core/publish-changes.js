// What a publish changes for readers, in the author's words: one entry for each thing. It compares two whole stored
// pages and leaves nothing out. What it can't show in words it says in a sentence, never with a key or a value from the
// stored page. Order in a list counts, order of keys doesn't.
import { migrateSection } from '../model/migrate-section.js';
import { shortLabel } from '../model/short-label.js';
import { blockChanges, differing, fieldTitle, kindOf, list, nameOf, putter, shown } from './publish-block.js';
import { layoutChanges, sameStoredData } from './publish-layout.js';
import { isRecord, known, own, said, UNSEEN, wordsIn } from './publish-words.js';

export { wordsIn };

/** @typedef {{ title: string | null, content: Record<string, unknown> }} Version */
/** `what` names it. `from` and `to` are its words now and after, '' for none. `note` says what is different when the
 * words don't. `stored`: it is kept in another form, or is a part that readers don't get, so they see the same.
 * `block` is one on the canvas, in the first section. `path` is for code, never for the page.
 * @typedef {{ kind: 'added' | 'removed' | 'changed' | 'moved' | 'stored', what: string, from: string, to: string,
 *   path: string, note?: string, block?: string }} Change */
/** @typedef {{ what: string, path: string, block?: string }} Place */

const PAGE = new Map([['slug', 'The page’s web address'], ['description', 'The page’s description']]);
const SEARCH = new Map([['title', 'The title in search results'], ['metaTitle', 'The title in search results'],
  ['description', 'The description in search results'], ['metaDescription', 'The description in search results']]);
const SECTION = new Map([['title', 'the title'], ['pageUrl', 'the page’s address']]);
const MARGINS = 'Its side margins are different.';

const lower = (/** @type {string} */ text) => /^(?:The|Section) /.test(text)
  ? text.charAt(0).toLowerCase() + text.slice(1) : text;
/** The ids of a list whose items all have one of their own, or null. @param {any} items @returns {string[] | null} */
function idsOf(items) {
  if (!Array.isArray(items)) return null;
  const ids = items.map((item) => own(item, 'id') ?? own(item, '_key'));
  return ids.every((id) => typeof id === 'string' && id) && new Set(ids).size === ids.length ? ids : null;
}
/** @param {any} section */
function readSection(section) {
  try { return migrateSection(section).section; } catch { return section; }
}
/** Everything that differs between what readers have (`before`, null when they can't see the page) and what they would
 * get. Empty only when the two are the same. @param {Version | null} before @param {Version} after
 * @returns {Change[]} */
export function publishChanges(before, after) {
  /** @type {Change[]} */ const out = [];
  const was = before?.content ?? {}, now = after.content;
  const put = putter(out);

  /** Items known by their ids: added, removed, moved, and `each` for one that differs. @param {any[]} a
   * @param {any[]} b @param {(item: any, id: string, here: boolean) => Place} placeOf @param {Place} order
   * @param {(item: any, page: Version | null) => string} words @param {(place: Place, a: any, b: any) => void} each
   * @returns {boolean} false when they have no ids */
  function items(a, b, placeOf, order, words, each) {
    const old = idsOf(a), ids = idsOf(b);
    if (!old || !ids) return false;
    ids.forEach((id, i) => {
      const at = old.indexOf(id), place = placeOf(b[i], id, true);
      if (at < 0) {
        const to = words(b[i], after);
        put('added', place, to ? { to } : { note: UNSEEN });
      } else if (!sameStoredData(a[at], b[i])) each(place, a[at], b[i]);
    });
    old.forEach((id, i) => {
      if (ids.includes(id)) return;
      const from = words(a[i], before);
      put('removed', placeOf(a[i], id, false), from ? { from } : { note: UNSEEN });
    });
    const kept = ids.filter((id) => old.includes(id));
    if (!sameStoredData(old.filter((id) => ids.includes(id)), kept)) put('moved', order);
    return true;
  }

  /** What differs in one section. @param {Place} place @param {any} a @param {any} b */
  function section(place, a, b) {
    const [from, to] = [a, b].map(readSection);
    if (sameStoredData(from, to)) return put('stored', place);
    const first = list(now.sections)[0] === b;
    /** @type {(item: any, id: string, here: boolean) => Place} */
    const placeOf = (item, id, here) => ({ path: `${place.path}/blocks/${id}`, ...(first && here ? { block: id } : {}),
      what: nameOf(item, here ? after : before) + (first ? '' : ` in ${lower(place.what)}`) });
    const order = { what: `The order of the blocks in ${lower(place.what)}`, path: `${place.path}/blocks` };
    const apart = items(own(from, 'blocks'), own(to, 'blocks'), placeOf, order, shown,
      (spot, one, two) => out.push(...blockChanges(spot, one, two, before, after)));
    let unseen = false;
    for (const key of differing(from, to)) {
      const label = SECTION.get(key), path = `${place.path}/${key}`;
      if (key === 'layout') layout(place, placeOf, from, to);
      else if (key === 'variant') put('changed', { ...place, path }, { note: MARGINS });
      else if (label) {
        put(kindOf(from[key], to[key]), { ...place, what: `${place.what}: ${label}`, path }, said(from[key], to[key]));
      } else if (key !== 'blocks' || !apart) unseen = true;
    }
    if (unseen) put('changed', place, { note: UNSEEN });
  }
  /** @param {Place} place @param {(item: any, id: string, here: boolean) => Place} placeOf @param {any} from
   * @param {any} to */
  function layout(place, placeOf, from, to) {
    const [a, b] = [from, to].map((one) => list(one.blocks));
    const find = (/** @type {any[]} */ blocks, /** @type {string} */ id) => blocks.find((one) => own(one, 'id') === id);
    const pages = (/** @type {string} */ id) => [a, b].filter((blocks) => find(blocks, id)).length;
    for (const { id, note, stored } of layoutChanges(from.layout, to.layout, pages)) {
      const spot = id === undefined ? { ...place, what: `${place.what}: the layout` } : placeOf(find(b, id), id, true);
      put(stored ? 'stored' : 'changed', id === undefined ? { ...spot, path: `${place.path}/layout` }
        : { ...spot, what: `${spot.what}: place and size`, path: `${place.path}/layout/${id}` }, { note });
    }
  }

  const same = (before ? before.title : null) === after.title;
  if (!same) put(kindOf(before?.title, after.title), { what: 'The page’s title', path: '/title' },
    said(before?.title, after.title));
  content();
  return out;

  function content() {
    let unseen = false;
    for (const key of differing(was, now)) {
      const [a, b] = [own(was, key), own(now, key)], path = `/${key}`, what = PAGE.get(key);
      // A site reads nothing, null and empty as the same here (PAGE_QUERY in page-shape.js).
      const empty = [a, b].every((one) => one == null || !Object.keys(one).length);
      if (['sections', 'fields', 'values'].includes(key) && empty) {
        put('stored', { what: 'The page', path });
      } else if (key === 'sections') sections(a ?? [], b ?? []);
      else if (key === 'values') values(isRecord(a) ? a : {}, isRecord(b) ? b : {});
      else if (key === 'fields') {
        // Which fields there are is for the editor. What they hold is said under `values`.
        put('stored', { what: 'The page’s fields', path });
      } else if (key === 'seo' && [a, b].every((one) => one == null || (isRecord(one) && known(one)))) {
        for (const one of differing(a ?? {}, b ?? {})) {
          const name = SEARCH.get(one), [from, to] = [own(a, one), own(b, one)];
          if (name) put(kindOf(from, to), { what: name, path: `${path}/${one}` }, said(from, to)); else unseen = true;
        }
        if (!differing(a ?? {}, b ?? {}).length) unseen = true;
      } else if (what) {
        const text = (/** @type {any} */ one) => key === 'slug' ? own(one, 'current') ?? one : one;
        put(kindOf(a, b), { what, path }, said(text(a), text(b)));
      } else unseen = true;
    }
    if (unseen) put(before ? 'changed' : 'added', { what: 'Something else on the page', path: '/' }, { note: UNSEEN });
  }
  /** @param {any} a @param {any} b */
  function sections(a, b) {
    const words = (/** @type {any} */ item, /** @type {Version | null} */ page) => [wordsIn(own(item, 'title')),
      ...list(own(item, 'blocks')).map((one) => shown(one, page))].filter((part) => part.trim()).join(' · ');
    const apart = Array.isArray(a) && Array.isArray(b) && items(a, b, (item, id, here) => {
      const title = shortLabel(wordsIn(own(item, 'title'))).trim();
      return { what: title ? `The section “${title}”` : `Section ${(here ? b : a).indexOf(item) + 1}`,
        path: `/sections/${id}` };
    }, { what: 'The order of the sections', path: '/sections' }, words, section);
    if (!apart) put('changed', { what: 'The page’s sections', path: '/sections' }, { note: UNSEEN });
  }
  /** What the fields hold. Only a field that the page has a definition of is shown. @param {any} a @param {any} b */
  function values(a, b) {
    const rest = [structuredClone(a), structuredClone(b)];
    const fields = new Map([...list(was.fields), ...list(now.fields)].filter((one) =>
      typeof own(one, 'name') === 'string').map((one) => [own(one, 'name'), one]));
    for (const [name, field] of fields) {
      const path = name.split('.'), [from, to] = [a, b].map((one) => path.reduce(own, one));
      for (const one of rest) {
        const holder = path.slice(0, -1).reduce(own, one);
        if (isRecord(holder)) delete holder[/** @type {string} */ (path.at(-1))];
      }
      if (sameStoredData(from, to)) continue;
      const what = fieldTitle(name, list(now.fields).includes(field) ? after : before);
      const words = own(field, 'type') === 'image' && wordsIn(from) === wordsIn(to)
        ? said(from, to, 'It has a new picture.') : said(answer(from), answer(to));
      put(kindOf(from, to), { what: what.charAt(0).toUpperCase() + what.slice(1), path: `/values/${name}` }, words);
    }
    if (sameStoredData(rest[0], rest[1])) return;
    put(before ? 'changed' : 'added', { what: 'Something in the page’s fields', path: '/values' }, { note: UNSEEN });
  }
}
/** A switch says yes or no. @param {any} value */
const answer = (value) => typeof value === 'boolean' ? value ? 'Yes' : 'No' : value;

