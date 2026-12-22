// How a row of email columns is written (mail-columns.js), and read back (mail-columns-check.js).
import { MAIL_GUTTER_PX } from './mail-article.js';

export const MAIL_BAND_PX = 600 - 2 * MAIL_GUTTER_PX;
export const GUTTER_PX = 24;
/** The space over a row of numbers, and over a column that is read: there the same on a phone, where each stands below
 * the one before it. */
export const NUMBERS_AIR = 20, COLUMN_AIR = 48;
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const mso = (/** @type {string} */ html) => `<!--[if mso]>${html}<![endif]-->`;

export const BAND_STYLE = `max-width: ${MAIL_BAND_PX}px;`;
// Outlook's ghost table, written and read back (`§` is a column's width, then the space over it).
export const GHOST_BAND = mso(`<table ${TABLE} width="${MAIL_BAND_PX}"><tr>`);
/** @param {number | string} width @param {number | string} air */
export const ghostColumn = (width, air) =>
  mso(`<td width="${width}" valign="top" style="padding-top: ${air}px;">`);
export const ghostNext = (/** @type {boolean} */ last) => mso(`</td>${last ? '' : `<td width="${GUTTER_PX}"></td>`}`);
export const GHOST_CLOSE = mso('</tr></table>');

/** @param {number | string} count */
export const bandOpen = (count) => `<tr><td data-columns="${count}"><div style="${BAND_STYLE}">${GHOST_BAND}`;
/** @param {number | string} width @param {number | string} cap the width and its gutter @param {boolean} last
 * @param {number | string} air */
export const columnOpen = (width, cap, last, air) => ghostColumn(width, air) +
  `<div style="display: inline-block; width: 100%; max-width: ${cap}px; margin-top: ${air}px;` +
  ` vertical-align: top;` +
  `${last ? '' : ` box-sizing: border-box; padding-right: ${GUTTER_PX}px;`}"><table ${TABLE} width="100%"><tbody>`;
/** @param {boolean} last */
export const columnClose = (last) => `</tbody></table></div>${ghostNext(last)}`;
export const BAND_CLOSE = `${GHOST_CLOSE}</div></td></tr>`;
