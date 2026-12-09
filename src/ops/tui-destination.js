import { boundField } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';
import { CONTROLS } from './tui-cells.js';

const ACTIONS = new Set(['action', 'link', 'button']);

/** @typedef {import('../model/binding.js').BindingBlock} Block */

/** A bound action keeps its field display and omits the saved href.
 * @param {{ type?: string, href?: unknown, binding?: unknown }} block */
export function actionDestination(block) {
  return ACTIONS.has(block.type) && !boundField(block) ? safePageUrl(block.href) : '';
}

/** @param {{ type?: string, href?: unknown, binding?: unknown, block?: Block }} node */
export function paneDestination(node) {
  const { block } = node;
  if (boundField(node) || boundField(block)) return '';
  const url = actionDestination({ type: node.type ?? block?.type, href: block?.href ?? node.href });
  // Whitespace cannot round-trip through the pane's wrapping and padding.
  return CONTROLS.test(url) || /\s/u.test(url) ? '' : url;
}
