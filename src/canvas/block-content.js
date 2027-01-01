import { canvasLabel } from '../model/block-name.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { buildAction } from './action.js';
export { appendActionHint } from './action.js';
import { buildFigure } from './figure.js';
import { buildForm } from './form.js';
import { heroLines } from './lead.js';
import { isAction } from './grid-read.js';
import { structuredType } from './catalog-structured.js';
import { buildCatalog, usesCatalog } from './page-render-catalog.js';
import { buildHeading, buildProse, DIVIDER_STYLE } from './prose.js';
export { DIVIDER_STYLE };

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

/** @returns {HTMLElement | undefined} Empty nested catalog blocks leave no placeholder. */
export function buildBlockContent(
  /** @type {Document} */ doc,
  /** @type {Block} */ block,
  /** @type {Place | undefined} */ p,
  /** @type {string} */ label,
  /** @type {FieldTitles | undefined} */ fields,
  /** @type {string[]} */ at,
  article = false,
  /** @type {object | undefined} */ values = undefined,
) {
  const nested = at.length > 2;
  if (usesCatalog(block)) {
    const node = buildCatalog(doc, block, at, (inner, place) => {
      const shown = liveReaderBlock(/** @type {Block} */ (inner), fields, undefined, values);
      if (!shown) return;
      return buildBlockContent(doc, shown, undefined, canvasLabel(shown, ''), fields, place, article, values);
    }, article);
    if (node || nested) return node;
  }
  if (isAction(block)) return buildAction(doc, block, label);
  if (block.type === 'divider') {
    const rule = doc.createElement('hr');
    rule.style.cssText = DIVIDER_STYLE;
    return rule;
  }
  const hero = heroLines(block);
  if (hero) {
    const group = doc.createElement('div');
    group.dir = 'auto';
    group.dataset.hero = '';
    group.append(buildHeading(doc, hero.head, label), buildProse(doc, hero.intro, '', fields, article));
    return group;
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
