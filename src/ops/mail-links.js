import { isRecord } from '../model/binding.js';
import { anchorCount, linkFragment } from './mail-fragments.js';
import { escape, isAnchorSlug, safeUrl } from './mail-markup.js';

/** @import {MailNode} from './mail-render.js' */
/** @import {DocValues} from '../model/binding.js' */
/** @typedef {'image-omitted' | 'image-description' | 'page-top-link'} SimpleFallback */
/** @typedef {{ kind: 'broken-anchor' | 'ambiguous-anchor', href: string, label: string }
 *   | { kind: 'duplicate-anchor', slug: string }} AnchorFallback */
/** @typedef {{ kind: 'relative-action' | 'relative-image', href: string, label: string }
 *   | { kind: 'image-no-alt', label: string }} RelativeFallback */
/** @typedef {{ blockId: string } & ({ kind: SimpleFallback } | AnchorFallback | RelativeFallback)} MailFallback */
/** @typedef {{ sectionId?: string, targets?: ReadonlyMap<string, number>, pageUrl?: unknown,
 *   note: (reason: SimpleFallback | AnchorFallback | RelativeFallback) => void }} Row */

/** @param {unknown} value */
export function urlAttribute(value) {
  // An empty attribute lets validation report a missing URL alongside other findings.
  return typeof value === 'string' ? escape(value) : '';
}

/** @param {unknown} href @param {string} [sectionId] */
export const isPageTopLink = (href, sectionId) => href === '#' || (!!sectionId && href === `#${sectionId}`);

/** @param {unknown} content */
function anchorOf(content) {
  const anchor = isRecord(content) ? content.anchor : undefined;
  return (isRecord(anchor) ? anchor.slug : undefined) ?? anchor;
}

/** A block anchor can make the section fragment a real target in the message.
 * @param {MailNode[]} nodes @param {string} [sectionId] */
export function mailPageTopSectionId(nodes, sectionId) {
  return nodes.some((node) => anchorOf(node?.content) === sectionId) ? undefined : sectionId;
}

/** Count the anchors as they will appear in HTML. @param {MailNode[]} nodes */
export function anchorTargets(nodes) {
  /** @type {Map<string, number>} */ const targets = new Map();
  for (const node of nodes) {
    const slug = anchorOf(node?.content);
    if (!isAnchorSlug(slug)) continue;
    const name = slug.toWellFormed();
    targets.set(name, (targets.get(name) ?? 0) + 1);
  }
  return targets;
}

/** @param {DocValues} content @param {Row} row */
export function rowAnchor(content, row) {
  const slug = anchorOf(content);
  if (!isAnchorSlug(slug)) return '';
  if (row.targets?.get(slug.toWellFormed()) > 1) {
    row.note({ kind: 'duplicate-anchor', slug: slug.toWellFormed() });
    return '';
  }
  return ` id="${escape(slug)}"`;
}

/** Reports a fragment that cannot link to exactly one row. @param {unknown} href @param {string} label
 * @param {Row} row */
export function anchorFallback(href, label, row) {
  if (!row.targets || typeof href !== 'string' || !href.startsWith('#') || !safeUrl(href, true)) return false;
  const count = anchorCount(row.targets, linkFragment(href));
  if (count === 1) return false;
  row.note({ kind: count ? 'ambiguous-anchor' : 'broken-anchor', href: href.toWellFormed(), label });
  return true;
}

/** A site path read against the page's own address, when that is https: what an inbox can load. Else ''.
 * @param {string} path @param {unknown} pageUrl */
export function pageAddress(path, pageUrl) {
  if (typeof pageUrl !== 'string' || !/^https:\/\//i.test(pageUrl) || !URL.canParse(path, pageUrl)) return '';
  const url = new URL(path, pageUrl);
  return url.protocol === 'https:' ? url.href : '';
}
