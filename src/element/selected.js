// What the controller holds as its selection: ids in the page's reading order.

/** @typedef {import('../model/types.js').Section} Section */

/** The selection as Undo keeps it, or null when nothing is chosen.
 * @param {Section | null} section @param {string[]} ids */
export const selectionOf = (section, ids) => (section && ids.length ? { section: section.id, ids: [...ids] } : null);

/** Whether two lists choose the same blocks. @param {string[]} a @param {string[]} b */
export const sameIds = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The section's own blocks among `ids`, in reading order. @param {Section | null} section @param {string[]} ids */
export function inReadingOrder(section, ids) {
  const wanted = new Set(ids);
  return section?.blocks.map((block) => block.id).filter((id) => wanted.has(id)) ?? [];
}
