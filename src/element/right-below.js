/** @typedef {import('../model/types.js').Section | null} Page */

/** Whether `id` stood below `above` in `page` with nothing between them but what is gone in `now` too.
 * @param {Page} page @param {Page} now @param {string} above @param {string} id */
export function rightBelow(page, now, above, id) {
  const ids = page?.blocks.map((block) => block.id) ?? [], from = ids.indexOf(above), to = ids.indexOf(id);
  return from >= 0 && from < to
    && !ids.slice(from + 1, to).some((between) => now?.blocks.some((block) => block.id === between));
}
