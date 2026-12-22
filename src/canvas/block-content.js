import { canvasLabel } from '../model/block-name.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { webBlock } from '../model/plain-block.js';
import { buildAction } from './action.js';
export { appendActionHint } from './action.js';
export { appendHints } from './read-only.js';
export { liveParts } from '../model/live-parts.js';
import { buildFigure } from './figure.js';
import { buildForm } from './form.js';
import { isAction } from './grid-read.js';
import { structuredType } from './catalog-structured.js';
import { buildCatalog, usesCatalog } from './page-render-catalog.js';
import { buildHeading, buildProse } from './prose.js';

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

export const DIVIDER_STYLE = 'color: var(--ui-foreground); border: 0; border-block-start: 1px solid;';

/** @returns {HTMLElement | undefined} Empty nested catalog blocks leave no placeholder. */
export function buildBlockContent(
  /** @type {Document} */ doc,
  /** @type {Block} */ block,
  /** @type {Place | undefined} */ p,
  /** @type {string} */ label,
  /** @type {FieldTitles | undefined} */ fields,
  /** @type {string[]} */ at,
  article = false,
) {
  const nested = at.length > 2;
  block = webBlock(block);
  if (usesCatalog(block)) {
    const node = buildCatalog(doc, block, at, (inner, place) => {
      const shown = liveReaderBlock(/** @type {Block} */ (inner), fields);
      if (shown) return buildBlockContent(doc, shown, undefined, canvasLabel(shown, ''), fields, place, article);
    }, article);
    if (node || nested) return node;
  }
  if (isAction(block)) return buildAction(doc, block, label);
  if (block.type === 'divider') {
    const rule = doc.createElement('hr');
    rule.style.cssText = DIVIDER_STYLE;
    return rule;
  }
  if (block.type === 'heading' || typeof block.heading === 'string') return buildHeading(doc, block, label);
  if (block.type === 'image' || block.type === 'figure') return buildFigure(doc, block, p);
  if (block.type === 'form') return buildForm(doc, block);
  return buildProse(doc, block, label, fields, article);
}

/** Add the summary to the roving description unless the block name already carries the words.
 * @param {Block} block @param {HTMLElement | undefined} content */
export function contentSummary(block, content) {
  if (content?.localName === 'details') return content.firstElementChild?.textContent;
  if (structuredType(block.type) && !canvasLabel(block, '')) return content?.getAttribute('aria-label');
}
