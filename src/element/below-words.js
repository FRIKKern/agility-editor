// Where a picture pasted into a text lands: below the words, once the text has been put in the page. A line under a
// block gets a block of its own then, and a paragraph that was emptied goes.

/** @param {string} id the block the text was open in @param {string[]} before the page's blocks while it was open
 * @param {string[]} now and once it is closed @returns {string} the block the picture follows */
export function belowWords(id, before, now) {
  let from = before.indexOf(id);
  while (from > 0 && !now.includes(before[from])) from--;
  let at = Math.max(0, now.indexOf(before[from]));
  while (at + 1 < now.length && !before.includes(now[at + 1])) at++;
  return now[at] ?? id;
}
