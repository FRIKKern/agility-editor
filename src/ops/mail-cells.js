// How Email sets a block's cell apart, as mail-render.js writes it and mail-markup.js reads it back. Mail apps ignore
// CSS custom properties, so no cell names a token: borders take the inherited text colour, and a fill takes the
// system colour pair of the reader's scheme (the page's text colour behind its background colour), the pair Web's
// primary button tokens resolve to on the default theme. Either way it follows the reader's light or dark scheme.
import { METRIC_CELL } from './mail-metric.js';

// A callout's card: a 1px frame and a 4px accent rule at its start.
export const CALLOUT_STYLE = 'padding: 12px 16px; border: 1px solid; border-left: 4px solid;';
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
