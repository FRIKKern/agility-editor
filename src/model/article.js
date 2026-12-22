export const SERIF = 'Iowan Old Style, Charter, Georgia, Noto Serif, Liberation Serif, Times New Roman, serif';

export const ARTICLE_LEFT = 5, ARTICLE_RIGHT = 21;
const { values } = Object, { sort } = Array.prototype, { isArray } = Array, { apply } = Reflect;

/** Whether the page looks like an article: typeface, reading column, left edge and gaps, on every surface. That is the
 * saved choice alone, so putting two blocks side by side changes those two and no other (decision 0012).
 * @param {import('./types.js').Section} section */
export const articleLook = (section) => section.layout?.article === true;

/** What `data-article` says on every surface: nothing without the look, '' on a page in one column, 'columns' where
 * blocks stand side by side in either layout. There no quote gives up its air (../canvas/page-css.js), so a row starts
 * level. @param {import('./types.js').Section} section @returns {'' | 'columns' | null} */
export function articleMark(section) {
  if (!articleLook(section)) return null;
  const frames = section.layout.frames;
  const stacked = [frames?.wide, frames?.compact].every((frame) => oneColumn(values(frame?.places ?? {})));
  return stacked ? '' : 'columns';
}

/** The same as a reader page writes it in its section's tag. @param {import('./types.js').Section} section */
export function articleAttribute(section) {
  const mark = articleMark(section);
  return mark === null ? '' : mark ? ` data-article="${mark}"` : ' data-article';
}

/**
 * Whether an article's blocks also stand one below the other, so moves, keys and new blocks follow that order. It
 * rests while two wide boxes actually sit side by side.
 * Both frames follow wide row order, independent of reading order, pinning and unplaced trailing
 * blocks. Boxes sharing rows still stack if one column span contains the other. Staggered
 * spans are separate columns even when their inside edges cross during a resize.
 * @param {import('./types.js').Section} section
 */
export function articleColumn(section) {
  if (!articleLook(section)) return false;
  return oneColumn(values(section.layout.frames?.wide?.places ?? {}));
}

/** Whether writing goes on below block `id`: in an article, and beside other boxes too while none of them crosses the
 * edges of the block's own column. @param {import('./types.js').Section} section @param {string} id */
export function writesOn(section, id) {
  if (section.layout?.article !== true) return false;
  const places = section.layout.frames?.wide?.places ?? {}, area = places[id]?.area;
  return !isArray(area) || oneColumn(values(places).filter((box) =>
    !isArray(box?.area) || (box.area[1] < area[3] && area[1] < box.area[3])));
}

/** A taller image may reach into the next row without forming another column.
 * Sort a temporary list of boxes, never the document or its places.
 * @param {import('./types.js').Place[]} boxes */
export function oneColumn(boxes) {
  for (let i = 0; i < boxes.length; i++) {
    const area = boxes[i]?.area;
    if (!isArray(area) || area.length !== 4) return false;
  }
  apply(sort, boxes, [(a, b) => a.area[0] - b.area[0]]);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i].area;
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j].area;
      if (b[0] >= a[2]) break;
      if ((a[1] < b[1] && a[3] < b[3]) || (b[1] < a[1] && b[3] < a[3])) return false;
    }
  }
  return true;
}
