// A heading's link target: the name an Action's `#name` reaches on every surface. The author sets it in the
// inspector, so rewording a heading never breaks a link to it. /live draws it as the heading's id, Email as its
// row's id. A name two headings share, or the page's own, marks no heading.
import { actionWords, headingWords } from './block-words.js';
import { boundField } from './bound-display.js';
import { shortLabel } from './short-label.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {{ id: string, slug: string, words: string }} Target */

const SHAPE = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;
const LINKS = new Set(['action', 'link', 'button']);
export const ANCHOR_MAX = 64;
export const ANCHOR_SHAPE_ERROR = 'Use letters, numbers, - and _ only, starting with a letter or number.';
export const ANCHOR_LONG_ERROR = `Keep the link target to ${ANCHOR_MAX} characters.`;

/** The saved name, `anchor` or `anchor.slug`. @param {unknown} block @returns {string} */
export function anchorOf(block) {
  if (!block || typeof block !== 'object') return '';
  const anchor = /** @type {Record<string, unknown>} */ (block).anchor;
  const slug = anchor && typeof anchor === 'object' ? /** @type {Record<string, unknown>} */ (anchor).slug : anchor;
  return typeof slug === 'string' ? slug : '';
}

/** What is wrong with a name's shape, or ''. An empty name means no link target. @param {string} value */
export function anchorShapeIssue(value) {
  if (!value) return '';
  if ([...value].length > ANCHOR_MAX) return ANCHOR_LONG_ERROR;
  return SHAPE.test(value) ? '' : ANCHOR_SHAPE_ERROR;
}

/** The headings with a well-shaped name, in page order. @param {readonly Block[]} blocks @returns {Target[]} */
export function headingTargets(blocks) {
  return blocks.filter((block) => block?.type === 'heading').flatMap((block) => {
    const slug = anchorOf(block);
    if (!slug || anchorShapeIssue(slug)) return [];
    const words = headingWords(block);
    const named = typeof words === 'string' && words.trim() ? words : slug;
    return [{ id: String(block.id), slug, words: shortLabel(named) }];
  });
}

/** The names that mark exactly one heading and are not the page's own.
 * @param {readonly Block[]} blocks @param {unknown} [sectionId] */
export function uniqueAnchors(blocks, sectionId) {
  const counts = new Map();
  for (const { slug } of headingTargets(blocks)) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  return new Set([...counts].filter(([slug, count]) => count === 1 && slug !== sectionId).map(([slug]) => slug));
}

/** Why a heading cannot take this name, or ''.
 * @param {string} value @param {readonly Block[]} blocks @param {unknown} sectionId @param {unknown} id */
export function anchorIssue(value, blocks, sectionId, id) {
  const shape = anchorShapeIssue(value);
  if (shape || !value) return shape;
  if (value === sectionId) return `The page itself is #${value}. Pick another link target.`;
  const other = headingTargets(blocks).find((target) => target.slug === value && target.id !== id);
  return other ? `Heading “${other.words}” already uses #${value}. Pick another link target.` : '';
}

/** A name from the heading's words that no other heading uses: "Specifications" → "specifications".
 * @param {string} words @param {readonly Block[]} blocks @param {unknown} sectionId @param {unknown} id */
export function suggestAnchor(words, blocks, sectionId, id) {
  const base = words.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, ANCHOR_MAX - 3).replace(/-+$/, '');
  if (!base) return '';
  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!anchorIssue(slug, blocks, sectionId, id)) return slug;
  }
  return '';
}

/** @param {string} fragment */
function decoded(fragment) {
  try { return decodeURIComponent(fragment); } catch { return fragment; }
}

/**
 * Each unbound link whose `#name` marks no heading on the page: not `#`, not the page's own name. Pass the blocks
 * readers see. @param {readonly Block[]} blocks @param {unknown} [sectionId]
 * @returns {{ blockId: string, href: string, label: string, message: string }[]}
 */
export function deadAnchorLinks(blocks, sectionId) {
  const names = uniqueAnchors(blocks, sectionId);
  return blocks.flatMap((block) => {
    const href = block?.href;
    if (!LINKS.has(String(block?.type)) || boundField(block) || typeof href !== 'string') return [];
    if (!href.startsWith('#') || href === '#' || href === `#${sectionId}`) return [];
    const name = href.slice(1);
    if (names.has(name) || names.has(decoded(name))) return [];
    const label = shortLabel(String(actionWords(block) || 'Link'));
    const message = `“${label}” links to ${href}, but no heading on this page has that link target.`;
    return [{ blockId: String(block.id), href, label, message }];
  });
}
