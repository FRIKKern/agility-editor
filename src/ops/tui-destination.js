import { boundField } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';

const ACTIONS = new Set(['action', 'link', 'button']);

/** @typedef {import('../model/binding.js').BindingBlock} Block */

/** A bound action keeps its field display and omits the saved href.
 * @param {{ type?: string, href?: unknown, binding?: unknown, block?: Block }} node */
export function paneDestination(node) {
  const { block } = node;
  if (!ACTIONS.has(node.type ?? block?.type) || boundField(node) || boundField(block)) return '';
  const url = safePageUrl(block?.href ?? node.href);
  return /[\s\p{Cc}\p{Bidi_Control}]/u.test(url) ? '' : url;
}
