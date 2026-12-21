// The links in mail markup: which URLs a mail may carry, which anchor targets one tag names, and whether each
// in-message link finds exactly one target. A tag's `id`, and an anchor's `name`, are decoded and counted once per
// tag; a `name` on any other element is a stray, reported so a link to it can be refused. Built-ins are those
// mail-markup-text.js took at load: no live String, RegExp, Map or Set member, and no iterator, decides a check.
import { isContactUrl, safeContactUrl } from '../model/page-url.js';
import { decode } from './mail-entities.js';
import { anchorCount, linkFragment } from './mail-fragments.js';
import { add, apply, holds, mapAt, mapPut, matches, newSet, put, run, starts } from './mail-markup-text.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ __proto__: null, fragment: string, path: string }} Link */

const BLANK_OR_CONTROL = /[\s\x00-\x1f\x7f-\x9f]/u, ATTRIBUTE = / ([a-z-]+)=\x22([^\x22]*)\x22/g;
const canParse = URL.canParse;
const UNSAFE_URL = /[\s\\\x00-\x1f\x7f-\x9f]/u, WEB = /^https?:\/\//i, SCHEME = /^[^/?#]*:/;

// An inbox button needs a destination outside the message; an in-message link is a chip.
export const ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {string} url @param {boolean} link */
export function safeUrl(url, link) {
  if (typeof url !== 'string' || !url || matches(UNSAFE_URL, url) || starts(url, '//')) return false;
  if (matches(WEB, url)) return apply(canParse, undefined, [url]);
  if (isContactUrl(url)) return link && !!safeContactUrl(url);
  return !matches(SCHEME, url);
}

// Root-relative paths and legacy bare paths both need a website to open them.
/** @param {unknown} href */
export function relativeMailUrl(href) {
  if (typeof href === 'string' && !starts(href, '#') && !matches(ABSOLUTE, href) && safeUrl(href, true)) return href;
}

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

/** Keeps an in-message link's fragment for linkFindings.
 * @param {Link[]} links @param {string} url @param {string} path */
export function noteLink(links, url, path) {
  put(links, { __proto__: null, fragment: linkFragment(url), path });
}

/** A finding for each kept link with no target, or with more than one.
 * @param {Link[]} links @param {Map<string, number>} targets @param {Finding[]} findings */
export function linkFindings(links, targets, findings) {
  for (let i = 0; i < links.length; i++) {
    const { fragment, path } = links[i], count = anchorCount(targets, fragment);
    if (count === 0)
      put(findings, { code: 'broken-anchor', path, message: 'This link has no anchor target' });
    else if (count > 1)
      put(findings, { code: 'ambiguous-anchor', path, message: 'This link matches multiple anchors' });
  }
}
