import { boundField } from '../model/bound-display.js';
import { safeActionUrl } from '../model/page-url.js';
import { CONTROLS } from './tui-cells.js';

const ACTIONS = new Set(['action', 'link', 'button']);
// Web draws these as buttons; Terminal frames their words as a form draws its submit, `[ Submit ]`.
const BUTTONS = new Set(['action', 'button']);
/** What a link to the section root reads as: the place it goes, never the section's raw id. */
export const PAGE_TOP = 'top of page';

/** @typedef {import('../model/binding.js').BindingBlock} Block */

/** An action pane's label row words, framed as a button. @param {unknown} type @param {string} words */
export const actionLabel = (type, words) =>
  BUTTONS.has(/** @type {string} */ (type)) && words ? `[ ${words} ]` : words;

/** A bound action keeps its field display and omits the saved href. A link to the section root reads PAGE_TOP.
 * @param {{ type?: string, href?: unknown, binding?: unknown }} block @param {unknown} [sectionId] */
export function actionDestination(block, sectionId) {
  if (!ACTIONS.has(block.type) || boundField(block) || block.href === '#') return '';
  if (typeof sectionId === 'string' && sectionId && block.href === `#${sectionId}`) return PAGE_TOP;
  return safeActionUrl(block.href);
}

/** @param {{ type?: string, href?: unknown, binding?: unknown, block?: Block }} node @param {unknown} [sectionId] */
export function paneDestination(node, sectionId) {
  const { block } = node;
  if (boundField(node) || boundField(block)) return '';
  const url = actionDestination({ type: node.type ?? block?.type, href: block?.href ?? node.href }, sectionId);
  // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
  return url !== PAGE_TOP && (CONTROLS.test(url) || /[\s\p{Cf}]/u.test(url)) ? '' : url;
}
