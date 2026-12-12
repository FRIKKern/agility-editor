// How Email sets a block's cell apart, as mail-render.js writes it and mail-markup.js reads it back. Mail apps ignore
// CSS custom properties, so no cell names a token: a rule takes the cell's text colour, and a fill is a system colour
// pair that follows the reader's light or dark scheme. A button fills with the page's text colour behind words in its
// background colour, the pair Web's primary button tokens resolve to on the default theme. A card (a callout or a
// metric) fills with the soft control face behind its text colour, as Web's tinted tiles do; a client that drops
// system colours keeps a callout's rule and draws a metric on the page itself (mail-matrix.js lists it).
import { CARD_FILL, METRIC_CELL } from './mail-metric.js';

// A callout's card: the soft fill and a 4px accent rule at its start, as Web draws it.
export const CALLOUT_STYLE = `padding: 12px 16px; border-left: 4px solid; ${CARD_FILL}`;
export const CALLOUT_CELL = ` data-block-type="callout" style="${CALLOUT_STYLE}"`;
// A quote's rule and indent, as Web draws them: a 4px rule at its start, its words set in from it.
export const QUOTE_CELL = ' data-block-type="quote" style="padding-left: 16px; border-left: 4px solid;"';
// The types whose cell draws a rule. Two in a row in one stack get the callout gap between them (mail-callout-gap.js),
// so each rule reads as its own block rather than one long one.
export const RULED = new Set(['callout', 'quote']);

/** The cell a block's row opens with: a callout's, a metric's or a quote's; other blocks have none.
 * @param {unknown} type the block's source type @param {boolean} metric */
export const cellOf = (type, metric) => type === 'quote' ? QUOTE_CELL : type !== 'callout' ? ''
  : metric ? METRIC_CELL : CALLOUT_CELL;

// A button is square, as Web draws it, and filled: the link and its cell both carry the fill, so a client that pads
// only one still fills the whole face. The cell supplies padding for Outlook via mso-padding-alt. A client that drops
// system colours keeps the 2px frame in the text colour around the words (mail-matrix.js lists it).
export const BUTTON_FILL = 'background-color: CanvasText;';
export const BUTTON_FRAME = 'border: 2px solid;';
export const BUTTON_TEXT = 'display: inline-block; padding: 12px 24px; font-weight: bold;';
export const BUTTON_OPEN = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"' +
  ` style="margin: 16px 0;"><tr><td style="${BUTTON_FRAME} mso-padding-alt: 12px 24px; ${BUTTON_FILL}">`;
export const BUTTON_LINK = ` style="${BUTTON_TEXT} ${BUTTON_FILL} color: Canvas; text-decoration: none;"`;
export const BUTTON_CLOSE = '</a></td></tr></table>';
// Any other Action is Web's smaller chip: the same fill with less padding, regular words and its link underline. A 1px
// frame in the text colour is the chip's outline where an app drops the fill. A Hero's action stays the button above.
export const CHIP_OPEN = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"' +
  ` style="margin: 12px 0;"><tr><td style="border: 1px solid; mso-padding-alt: 4px 8px; ${BUTTON_FILL}">`;
export const CHIP_LINK = ` style="display: inline-block; padding: 4px 8px; ${BUTTON_FILL} color: Canvas;"`;
/** A chip around a link's address and words, also used as a pattern by mail-markup.js.
 * @param {string} href @param {string} words @param {string} [dir] */
export const chip = (href, words, dir = ' dir="auto"') =>
  `${CHIP_OPEN}<a href="${href}"${CHIP_LINK}${dir}>${words}${BUTTON_CLOSE}`;
