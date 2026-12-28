// What stands in Layout's fields (place-inspector.js) for a block without a place of its own, and what is wrong with
// the numbers typed there.

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */

/** @param {Section} section @param {Record<string, Place>} places @param {string} id @param {number} cols */
export function stackedArea(section, places, id, cols) {
  // Match the canvas fallback for a child without a place in a pinned frame.
  let row = Object.values(places).reduce((end, place) => Math.max(end, place.area[2]), 1);
  for (const child of section.blocks) {
    if (child.id === id) break;
    if (!Object.hasOwn(places, child.id)) row++;
  }
  return [row, 1, row + 1, cols + 1];
}

/** @param {number[]} values @param {number} cols @param {number} [rows] */
export function fieldIssues(values, cols, rows = Infinity) {
  const [row, col, rowSpan, colSpan, z, x, y] = values;
  const whole = (/** @type {number} */ n) => Number.isInteger(n) && n >= 1;
  const percent = (/** @type {number} */ n) => Number.isFinite(n) && n >= 0 && n <= 100;
  const rowEnd = row + rowSpan, colEnd = col + colSpan;
  const validCol = whole(col) && col <= cols, validColSpan = whole(colSpan) && colSpan <= cols;
  const invalidRowEnd = whole(row) && row <= rows && (!Number.isInteger(rowEnd) || rowEnd <= row);
  const heightIssue = whole(row) && whole(rowSpan) && row <= rows && rowSpan <= rows && rowEnd > rows + 1
    ? `Row and span must fit within ${rows} rows.` : '';
  const invalidWidth = validCol && validColSpan && (colEnd > cols + 1 || colEnd <= col);
  const widthIssue = invalidWidth ? `Column and span must fit within ${cols} columns.` : '';
  return [
    !whole(row) ? 'Enter a whole row number of 1 or more.'
      : row > rows ? `Enter a whole row number from 1 to ${rows}.` : heightIssue,
    validCol ? widthIssue : `Enter a whole column number from 1 to ${cols}.`,
    !whole(rowSpan) ? 'Enter a whole row span of 1 or more.'
      : rowSpan > rows ? `Enter a whole row span from 1 to ${rows}.`
      : invalidRowEnd ? 'Use a smaller row or row span.' : heightIssue,
    validColSpan ? widthIssue : `Enter a whole column span from 1 to ${cols}.`,
    Number.isInteger(z) ? '' : 'Enter a whole layer number.',
    percent(x) ? '' : 'Enter a percentage from 0 to 100.',
    percent(y) ? '' : 'Enter a percentage from 0 to 100.',
  ];
}
