import { boundField } from '../model/bound-display.js';
import { safeActionUrl } from '../model/page-url.js';
import { CONTROLS } from './tui-cells.js';

const ACTIONS = new Set(['action', 'link', 'button']);

/** @typedef {import('../model/binding.js').BindingBlock} Block */

/** A bound action keeps its field display and omits the saved href.
 * @param {{ type?: string, href?: unknown, binding?: unknown }} block */
export function actionDestination(block) {
  if (!ACTIONS.has(block.type) || boundField(block) || block.href === '#') return '';
  return safeActionUrl(block.href);
}

/** @param {{ type?: string, href?: unknown, binding?: unknown, block?: Block }} node */
export function paneDestination(node) {
  const { block } = node;
  if (boundField(node) || boundField(block)) return '';
  const url = actionDestination({ type: node.type ?? block?.type, href: block?.href ?? node.href });
  // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
  return CONTROLS.test(url) || /[\s\p{Cf}]/u.test(url) ? '' : url;
}
