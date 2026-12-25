/** The words a commit would set: one line for a heading, trimmed; '' when blank. */
export function cleanText(/** @type {string} */ value, /** @type {boolean} */ multiline) {
  return (multiline ? value : value.replace(/\s+/g, ' ')).trim();
}

/** The paragraphs a text box holds: one, but for a heading that was refused with lines written below it (`lines`). Then
 * each is sent as it stands, and on Enter (`advance`) writing goes on in a new one below the last. Without words in its
 * first line it is one still, since a heading can't be sent without them.
 * @param {string} value @param {boolean} lines @param {boolean} advance */
export function paragraphsIn(value, lines, advance) {
  const all = lines ? value.split('\n') : [];
  if (all.length < 2 || !all[0].trim()) return [value];
  return advance && all[all.length - 1].trim() ? [...all, ''] : all;
}
