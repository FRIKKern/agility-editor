// The space between two blocks of one stack that have none of their own: two ruled cells (mail-cells.js), or a picture
// with no caption and what stands under it: another picture, or in a column its own heading, which gives up its space.
// The regular expressions' `exec` is taken at load.
const apply = Reflect.apply, exec = RegExp.prototype.exec;
export const CALLOUT_GAP = '<tr><td height="12" style="font-size: 12px; line-height: 12px; '
  + 'mso-line-height-rule: exactly;">&nbsp;</td></tr>';

/** The space over a column that stands below another, and over what comes after the last; and after numbers. */
export const COLUMN_GAP = CALLOUT_GAP.replaceAll('12', '48'), NUMBERS_GAP = CALLOUT_GAP.replaceAll('12', '32');

/** A row that opens on a picture, or a heading with no space over it, after its field markers. mail-markup.js reads it
 * at a place in the mail. */
export const PICTURE_ROW =
  /<tr[^<>]*><td[^<>]*>(?:<span data-field-ref="[^"<>]*"><\/span>)*(?:<img |<h[1-6] style="[^"<>]*margin-top: 0;")/y;
const PICTURE_END = /<img [^<>]*><\/td><\/tr>$/;

/** Whether a rendered row opens on one of those. @param {string} row */
export function opensUnderPicture(row) {
  PICTURE_ROW.lastIndex = 0;
  return apply(exec, PICTURE_ROW, [row]) !== null;
}
/** Whether a rendered row ends on a picture, with no caption under it. @param {string} row */
export const endsOnPicture = (row) => apply(exec, PICTURE_END, [row]) !== null;
