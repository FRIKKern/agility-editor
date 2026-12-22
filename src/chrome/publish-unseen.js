// Whether something in the stored page changed that gives readers nothing new. Each part that differs is put back, one
// at a time, and the page is drawn again: when the drawing stays the same, readers don't get that part.
import { isRecord } from './barkpark-published.js';
import { asText, drawnPage } from './drawn-page.js';

/** @typedef {import('./barkpark-published.js').Version} Version */

/** Settings that have a row of their own when they are plain words. */
const TOLD = { slug: ['current'], description: [], seo: ['title', 'metaTitle', 'description', 'metaDescription'] };

/** @param {any} a @param {any} b @returns {boolean} */
export function sameStored(a, b) {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((one, i) => sameStored(one, b[i]));
  if (!isRecord(a)) return a === b;
  const keys = Object.keys(a);
  return isRecord(b) && keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && sameStored(a[key], b[key]));
}
/** @param {any} a @param {any} b */
const differing = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) =>
  Object.hasOwn(a, key) !== Object.hasOwn(b, key) || !sameStored(a[key], b[key]));
/** `now` with one key as it was. @param {any} now @param {any} was @param {string} key */
function putBack(now, was, key) {
  const { [key]: _gone, ...rest } = now;
  return Object.hasOwn(was, key) ? { ...rest, [key]: was[key] } : rest;
}
/** A layout with one block in it. @param {string} id */
const ONE = (id) => ({ mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true, places: { [id]: { area: [1, 1, 3, 13] } } }, compact: { cols: 8 } } });
/** @param {any} list @returns {Map<string, any>} */
const byId = (list) => new Map((Array.isArray(list) ? list : []).map((one) => [one?.id, one]));

/** @param {Version | null} before @param {Version} after @param {boolean} told whether something is said already
 * @returns {boolean} */
export function givesNothingNew(before, after, told) {
  const was = before?.content ?? {}, now = after.content;
  if ((before?.title ?? null) === after.title && sameStored(was, now)) return false;
  if (!told || ((before?.title ?? null) !== after.title && (before?.title ?? '') === (after.title ?? ''))) return true;
  const drawn = asText(drawnPage(after));
  // One that can't be drawn says nothing.
  /** @param {Record<string, unknown>} content */
  const unchanged = (content) => asText(drawnPage({ title: null, content })) === drawn;

  for (const key of differing(was, now)) {
    if (key === 'sections') continue;
    const [a, b] = [was[key], now[key]];
    if (key === 'fields' || key === 'values') {
      if (!isRecord(a) || !isRecord(b)) { if (unchanged(putBack(now, was, key))) return true; continue; }
      for (const name of differing(a, b)) if (unchanged({ ...now, [key]: putBack(b, a, name) })) return true;
    } else if (!plainSetting(key, a, b)) return true;
  }
  const old = byId(was.sections), sections = /** @type {any[]} */ (now.sections ?? []);
  return sections.some((section, i) => {
    const past = old.get(section.id) ?? { type: section.type, id: section.id, layout: section.layout, blocks: [] };
    const swap = (/** @type {any} */ next) => ({ ...now, sections: sections.with(i, next) });
    if (differing(past, section).some((key) => key !== 'blocks' && unchanged(swap(putBack(section, past, key))))) {
      return true;
    }
    const blocks = byId(past.blocks);
    return section.blocks.some((/** @type {any} */ block, /** @type {number} */ n) => {
      const one = blocks.get(block.id) ?? { type: block.type, id: block.id };
      if (sameStored(one, block)) return false;
      // Drawn alone, as many blocks may have changed.
      const alone = (/** @type {any} */ next) => asText(drawnPage({ title: null, content: { ...now,
        sections: [{ ...section, layout: ONE(block.id), blocks: [next] }] } }));
      const own = alone(block);
      return own !== null && differing(one, block).some((key) => key !== 'type'
        && alone(putBack(block, one, key)) === own);
    });
  });
}
/** Whether a setting's difference is all in the words that have a row. @param {string} key @param {any} a
 * @param {any} b */
function plainSetting(key, a, b) {
  const words = (/** @type {any} */ value) => value === undefined || typeof value === 'string';
  if (!Object.hasOwn(TOLD, key)) return false;
  if (words(a) && words(b)) return key !== 'seo';
  const inner = TOLD[key];
  const whole = (/** @type {any} */ value) => value === undefined ? {} : value;
  if (!isRecord(whole(a)) || !isRecord(whole(b))) return false;
  return differing(whole(a), whole(b)).every((one) => inner.includes(one) && words(whole(a)[one])
    && words(whole(b)[one]));
}
