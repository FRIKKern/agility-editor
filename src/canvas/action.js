import { actionWords } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { safeActionUrl } from '../model/page-url.js';
import { leadStyle } from './lead.js';

/** @typedef {import('../model/types.js').Block} Block */

/** The destination of a displayed action. A link binding without a value has no destination. @param {Block} block */
export function actionHref(block) {
  return block.href === undefined && boundField(block) ? '' : safeActionUrl(block.href) || '#';
}

/** @param {Document} doc @param {Block} block @param {string} label */
export function buildAction(doc, block, label) {
  const href = actionHref(block);
  const link = href ? doc.createElement('a') : null;
  const node = link ?? doc.createElement('span');
  node.dataset.slot = block.type === 'link' ? 'agility-link' : 'agility-action';
  node.textContent = String(actionWords({ text: block.text, label }));
  const lead = leadStyle(block, !!link);
  if (lead) node.style.cssText = lead;
  if (link) {
    link.href = href;
    if (block.type === 'link') link.style.cssText = 'color: inherit; text-decoration: underline;';
    link.tabIndex = -1;
    link.draggable = false;
    for (const event of ['click', 'auxclick']) link.addEventListener(event, (e) => e.preventDefault());
  }
  return node;
}
