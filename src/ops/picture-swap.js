// When a picture's description may be left empty. A description says what its picture shows, so when an edit puts
// another picture in the block, the same edit may empty it: the page then has no description until someone writes one,
// and Check page asks for it, instead of the old picture's words passing for the new one's. No other edit may.

/** Whether `changes` puts another picture where the block had one and leaves its description empty. The new picture's
 * address, and that the block has these fields at all, are checked with the rest of the edit. `block` is the edit's
 * own copy of plain data, as it was before the edit.
 * @param {Record<string, unknown>} block @param {[string, unknown][]} changes */
export function swapped(block, changes) {
  const now = Object.hasOwn(block, 'src') ? block.src : undefined;
  if (typeof now !== 'string' || !now.trim()) return false;
  let another = false, emptied = false;
  for (const [field, value] of changes) {
    if (field === 'src') another = value !== now;
    if (field === 'alt') emptied = value === '';
  }
  return another && emptied;
}
