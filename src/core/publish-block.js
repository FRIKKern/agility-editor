// What a publish changes in one block, in the author's words. The block is named by the words readers get from it.
import { displayBlock, readerGap } from '../model/bound-display.js';
import { typeName } from '../model/block-type-name.js';
import { shortLabel, withoutStop } from '../model/short-label.js';
import { sameStoredData } from './publish-layout.js';
import { blockText, contentFields, fieldName, isEditorName, isRecord, own, said, UNSEEN } from './publish-words.js';

/** @typedef {import('./publish-changes.js').Change} Change */
/** @typedef {import('./publish-changes.js').Place} Place */
/** @typedef {import('./publish-changes.js').Version} Version */

export const list = (/** @type {any} */ value) => Array.isArray(value) ? value : [];
/** Adds a change to `out`. @param {Change[]} out */
export const putter = (out) => (/** @type {Change['kind']} */ kind, /** @type {Place} */ place,
  /** @type {{ from?: string, to?: string, note?: string }} */ { from = '', to = '', note } = {}) =>
  void out.push({ kind, ...place, from, to, ...(note ? { note } : {}) });
const an = (/** @type {string} */ type) => `${/^[aeiou]/i.test(type) ? 'an' : 'a'} ${type.toLowerCase()}`;
/** The keys that differ. @param {any} a @param {any} b */
export const differing = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) =>
  Object.hasOwn(a, key) !== Object.hasOwn(b, key) || !sameStoredData(a[key], b[key]));
/** @param {any} a @param {any} b */
export const kindOf = (a, b) => a == null ? 'added' : b == null ? 'removed' : 'changed';

/** A block as readers get it, filled from its field when it has one. One that readers don't get holds nothing.
 * @param {any} block @param {Version | null} page @returns {any} */
function view(block, page) {
  const values = own(page?.content, 'values'), fields = list(own(page?.content, 'fields'));
  const doc = isRecord(values) ? values : {};
  try { return readerGap(block, doc, fields).message ? {} : displayBlock(block, doc, fields); } catch { return {}; }
}
/** The words that readers get from a block. @param {any} block @param {Version | null} page */
export const shown = (block, page) => blockText(view(block, page));
/** @param {any} name @param {Version | null} page */
export function fieldTitle(name, page) {
  const title = own(list(own(page?.content, 'fields')).find((field) => own(field, 'name') === name), 'title');
  return typeof title === 'string' && title.trim() ? `the field “${shortLabel(title)}”` : 'a field without a title';
}

/** @param {any} block @param {Version | null} page */
export function nameOf(block, page) {
  const type = typeName(own(block, 'type'));
  const words = withoutStop(shortLabel(shown(block, page).split(' · ')[0]).trim());
  return words ? `${type} “${words}”` : type;
}

/** What differs in a block that is on both pages. Never empty when they do.
 * @param {Place} place @param {any} a @param {any} b @param {Version | null} before @param {Version} after
 * @returns {Change[]} */
export function blockChanges(place, a, b, before, after) {
  const type = own(b, 'type');
  /** @type {Change[]} */ const out = [];
  const put = putter(out);
  /** @param {string} label */
  const part = (label) => ({ ...place, what: `${place.what}: ${label}` });
  let unseen = false;
  const [now, then] = [view(a, before), view(b, after)];
  if (own(a, 'type') !== type) {
    const [from, to] = [shown(a, before), shown(b, after)];
    put('changed', part('the kind of block'), { from, to,
      note: `It was ${an(typeName(own(a, 'type')))} and is now ${an(typeName(type))}.` });
  }
  const content = new Set([...contentFields(own(a, 'type')), ...contentFields(type), 'tone', 'variant']);
  /** @type {Set<string>} */ const told = new Set();
  for (const key of differing(a, b)) {
    if (key === 'type') continue;
    if (key === 'binding') { filling(part, a, b); continue; }
    if (isEditorName(type, key)) { put('stored', { ...place, path: `${place.path}/${key}` }); continue; }
    if (!content.has(key)) { unseen = true; continue; }
    const { label, note } = fieldName(key), [from, to] = [own(now, key), own(then, key)];
    // Words that a field takes the place of, or a block that readers don't get.
    if (sameStoredData(from, to)) {
      put('stored', { ...part(label), path: `${place.path}/${key}` });
      continue;
    }
    const words = said(from, to, note);
    if (words.note === UNSEEN) { unseen = true; continue; }
    // Two keys for the same thing, as a width and a height, are told once.
    if (words.note && told.has(label)) continue;
    told.add(label);
    put(words.note ? 'changed' : kindOf(from, to), { ...part(label), path: `${place.path}/${key}` },
      words);
  }
  if (unseen || !out.length) put('changed', place, { note: UNSEEN });
  return out;

  /** Which field fills a block. @param {(label: string) => Place} part @param {any} a @param {any} b */
  function filling(part, a, b) {
    const [from, to] = [a.binding, b.binding], [old, field] = [own(from, 'field'), own(to, 'field')];
    if (typeof (field ?? old) !== 'string') { put('changed', place, { note: UNSEEN }); return; }
    const spot = { ...part('where its words come from'), path: `${place.path}/binding` };
    const words = { from: shown(a, before), to: shown(b, after) };
    if (old !== field) {
      const note = field !== undefined ? `Its words now come from ${fieldTitle(field, after)}.`
        : `Its words no longer come from ${fieldTitle(old, before)}.`;
      return put('changed', spot, { ...words, note });
    }
    const empty = [own(from, 'fallback'), own(to, 'fallback')];
    if (!sameStoredData(empty[0], empty[1])) {
      put(kindOf(empty[0], empty[1]), part('what it says when its field is empty'), said(empty[0], empty[1]));
    }
    if (differing(from ?? {}, to ?? {}).some((key) => key !== 'fallback') || !isRecord(from) || !isRecord(to)) {
      put('changed', spot, { ...words, note: `How ${fieldTitle(field, after)} fills it is different.` });
    }
  }
}
