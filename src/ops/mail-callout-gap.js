// The space between two blocks of one stack that have none of their own: two ruled cells (mail-cells.js), or two
// pictures where the first has no caption. The regular expressions' `exec` is taken at load.
const apply = Reflect.apply, exec = RegExp.prototype.exec;
export const CALLOUT_GAP = '<tr><td height="12" style="font-size: 12px; line-height: 12px; '
  + 'mso-line-height-rule: exactly;">&nbsp;</td></tr>';

/** A row that opens on a picture, after its field markers; mail-markup.js reads it at a place in the mail. */
export const PICTURE_ROW = /<tr[^<>]*><td[^<>]*>(?:<span data-field-ref="[^"<>]*"><\/span>)*<img /y;
const PICTURE_END = /<img [^<>]*><\/td><\/tr>$/;

/** Whether a rendered row opens on a picture. @param {string} row */
export function opensOnPicture(row) {
  PICTURE_ROW.lastIndex = 0;
  return apply(exec, PICTURE_ROW, [row]) !== null;
}
/** Whether a rendered row ends on a picture, with no caption under it. @param {string} row */
export const endsOnPicture = (row) => apply(exec, PICTURE_END, [row]) !== null;
