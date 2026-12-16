// How Email draws a metric (a callout whose tone is 'metric', block-words.js): its figure, the callout's title, large
// over its label. Mail apps ignore CSS custom properties, so the size is in pixels; the colour stays inherited.
import { hasText } from '../model/block-words.js';
import { decode } from './mail-entities.js';
import { AUTO_DIR } from './mail-preheader.js';

export const FIGURE = ' style="font-size: 28px; line-height: 1.2;"';
// How a callout's title opens, a figure or not, as mail-markup.js reads it back (a pattern source).
export const TITLE = `<p(?:${FIGURE.replaceAll('.', '\\.')})?${AUTO_DIR}><strong>`;
// A metric's cell. Web draws the metric as a tinted tile with no accent rule; mail draws the tile with a card's soft
// system colour pair (mail-cells.js), and the callout's 4px accent rule is left out.
// A card's soft fill and the text colour paired with it, a metric's and a callout's alike.
export const CARD_FILL = 'background-color: ButtonFace; color: ButtonText;';
export const METRIC_CELL = ` data-block-type="callout" style="padding: 12px 16px; ${CARD_FILL}"`;

/**
 * Whether a callout read back from Email is one mail-render.js writes. A title is drawn only when it has visible
 * words, on every surface (block-words.js), and it is a figure exactly when its cell is a metric's: the cell carries
 * the tone, so a plain callout never takes the figure's size and a metric never loses it.
 * @param {RegExpExecArray} note the callout's words, matched from TITLE @param {string | undefined} cell the row's cell
 */
export const calloutFits = ([words, title], cell) => title === undefined
  || (hasText(decode(title)) && words.startsWith(`<p${FIGURE}`) === (cell === METRIC_CELL));
