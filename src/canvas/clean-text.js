/** The words a commit would set: one line for a heading, trimmed; '' when blank. */
export function cleanText(/** @type {string} */ value, /** @type {boolean} */ multiline) {
  return (multiline ? value : value.replace(/\s+/g, ' ')).trim();
}
