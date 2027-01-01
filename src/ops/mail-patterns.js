// The checkpoint and article admit only their own literal table, quote, image and type styles.
import { ARTICLE_OPEN, ARTICLE_STYLES, PHOTO, PULL } from './mail-article.js';
import { ATTRIBUTE_REFERENCE } from './mail-entities.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, CALLOUT_CELL, chip, QUOTE_CELL } from './mail-cells.js';
import { FLAT_STYLE, orFlat } from './mail-column-top.js';
import { LEAD_STYLE } from './mail-lead.js';
import { AUTO_DIR, ESCAPED, ESCAPED_CHAR } from './mail-preheader.js';
import { METRIC_CELL, TITLE } from './mail-metric.js';

export const OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"' +
  ' style="width: 100%; max-width: 600px;"><tbody>';
export const CLOSE = '</tbody></table>';
export const END_ROW = '</td></tr>';
export const IMAGE_STYLE = ' style="display: block; max-width: 100%; height: auto;"';
export const CODE_STYLE = ' style="white-space: pre-wrap;"';
export const DESCRIPTION_STYLE = ' style="font-style: italic;"';
const ATTRIBUTE_VALUE = String.raw`(?:[^<>&\x22\x27]|${ATTRIBUTE_REFERENCE})*`;
const ID = `(?: id="${ATTRIBUTE_VALUE}")`;
const NAME = `(?: name="${ATTRIBUTE_VALUE}")`;
const ANCHOR_TARGET = `(?:${ID}${NAME}?|${NAME}${ID}?)`;
// Parse stray names so links to them can receive a broken-anchor finding.
const STRAY_NAME = `(?: name="(?:${ESCAPED_CHAR}|${ATTRIBUTE_REFERENCE})*")`;
const ELEMENT_ATTRS = `(?:${ID}|${ID}?${STRAY_NAME}|${STRAY_NAME}${ID})?`;
const cards = `${CALLOUT_CELL}|${METRIC_CELL}`.replace(/[()]/g, '\\$&');
export const CALLOUT = new RegExp(`(?:${TITLE}(${ESCAPED})</strong></p>)?<p${AUTO_DIR}>${ESCAPED}</p>${END_ROW}`, 'y');
export const REF = /<span data-field-ref="([a-zA-Z0-9_.-]+)"><\/span>/y;

function patterns(article) {
  const quote = article ? PULL : QUOTE_CELL, photo = article ? PHOTO : IMAGE_STYLE;
  const ROW = new RegExp(`<tr${ELEMENT_ATTRS}><td data-block-id="(${ESCAPED})"${ELEMENT_ATTRS}`
    + `(?:(${cards})|${quote.replace(/[.]/g, '\\.')})?>`, 'y');
  const P_STYLE = orFlat([DESCRIPTION_STYLE, LEAD_STYLE].join('|') + (article ? '|' + ARTICLE_STYLES : ''))
    + `|${FLAT_STYLE}`;
  // One order of marks: bold, italic, code. Each part opens with a tag, so words are read one way only.
  const lines = `${ESCAPED}(?:<br>${ESCAPED})*`, code = `<code>${lines}</code>`;
  const italic = `<em>(?:${code}|${lines})</em>`, bold = `<strong>(?:${italic}|${code}|${lines})</strong>`;
  const inner = `${ESCAPED}(?:(?:${bold}|${italic}|${code}|<br>)${ESCAPED})*`;
  const link = `<a href="${ATTRIBUTE_VALUE}">${inner}</a>`;
  const CONTENT = new RegExp([
    String.raw`<(?<tag>h[1-6])(?:${P_STYLE})?${ELEMENT_ATTRS}${AUTO_DIR}>(?<text>${ESCAPED})</\k<tag>>`,
    `<p(?:${P_STYLE}|${orFlat(CODE_STYLE)})?${ELEMENT_ATTRS}${AUTO_DIR}>${ESCAPED}(?:<br>${ESCAPED})*</p>`,
    `<p(?:${P_STYLE})? data-rich="true" dir="auto">${inner}(?:${link}${inner})*</p>`,
    `<a(?: href="(?<href>${ATTRIBUTE_VALUE})"${ANCHOR_TARGET}?|${ANCHOR_TARGET})${AUTO_DIR}>${ESCAPED}</a>`,
    `<img src="(?<src>${ATTRIBUTE_VALUE})" alt="(?<alt>${ESCAPED})"${photo}${ELEMENT_ATTRS}>`,
    `${BUTTON_OPEN}<a href="(?<button>${ATTRIBUTE_VALUE})"${BUTTON_LINK}${AUTO_DIR}>`
      + `(?<label>${ESCAPED})${BUTTON_CLOSE}`,
    chip(`(?<chip>${ATTRIBUTE_VALUE})`, `(?<word>${ESCAPED})`, AUTO_DIR),
  ].join('|'), 'y');
  return Object.freeze({ ROW, CONTENT, quoteCell: quote, open: article ? ARTICLE_OPEN : OPEN });
}

export const CHECKPOINT = patterns(false);
export const ARTICLE = patterns(true);
