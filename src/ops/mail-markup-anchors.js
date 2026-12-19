// Which anchor targets one mail tag names: its `id`, and an anchor's `name`, each decoded and counted once per tag.
// A `name` on any other element is a stray, reported so a link to it can be refused. Built-ins are those
// mail-markup-text.js took at load: no live String, RegExp, Map or Set member, and no iterator, decides a target.
import { decode } from './mail-entities.js';
import { add, holds, mapAt, mapPut, matches, newSet, put, run, starts } from './mail-markup-text.js';

/** @typedef {import('../model/types.js').Finding} Finding */

const BLANK_OR_CONTROL = /[\s\x00-\x1f\x7f-\x9f]/u, ATTRIBUTE = / ([a-z-]+)=\x22([^\x22]*)\x22/g;

/** @param {unknown} value @returns {value is string} */
export const isAnchorSlug = (value) => typeof value === 'string' && value !== '' && !matches(BLANK_OR_CONTROL, value);

/** Counts the tag's targets into `targets`, and whether it has a stray name. */
/** @param {string} tag @param {Map<string, number>} targets @param {string} path @param {Finding[]} findings */
export function collectTargets(tag, targets, path, findings) {
  const anchor = starts(tag, '<a ');
  /** @type {Set<string>} */ const seen = newSet();
  /** @type {string[]} */ const elementTargets = [];
  let strayName = false;
  for (let found = run(ATTRIBUTE, tag, 0); found !== null; found = run(ATTRIBUTE, tag)) {
    const name = found[1];
    if (name === 'name' && !anchor) strayName = true;
    else if (name === 'id' || name === 'name') {
      const slug = decode(found[2]);
      if (!isAnchorSlug(slug)) put(findings, {
        code: 'mail-anchor', path, message: `${name} needs a nonempty anchor value without whitespace or controls`,
      });
      else if (!holds(seen, slug)) {
        add(seen, slug);
        put(elementTargets, slug);
      }
    }
  }
  for (let i = 0; i < elementTargets.length; i++) {
    const name = elementTargets[i], count = mapAt(targets, name) ?? 0;
    mapPut(targets, name, count + 1);
    if (count) put(findings, { code: 'duplicate-anchor', path, message: `Anchor "${name}" has multiple targets` });
  }
  return strayName;
}
