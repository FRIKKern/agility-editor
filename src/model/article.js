// The pinned BarkUI Ember background in sRGB for a standalone article. The contrast test checks
// these channels against tokens.css. A host can override the paper without changing its controls.
const channels = [253, 252, 251];
export const LIGHT_PAPER = '#' + channels.map(c => c.toString(16)).join('');
export const SERIF = 'Iowan Old Style, Charter, Georgia, Noto Serif, Liberation Serif, Times New Roman, serif';

export const ARTICLE_LEFT = 5, ARTICLE_RIGHT = 21;
const { values } = Object, { sort } = Array.prototype, { isArray } = Array, { apply } = Reflect;

/**
 * Article is a saved choice. Suspend it only while two wide boxes actually sit side by side.
 * Both frames follow wide row order, independent of reading order, pinning and unplaced trailing
 * blocks. Boxes sharing rows still stack if one column span contains the other. Staggered
 * spans are separate columns even when their inside edges cross during a resize.
 * @param {import('./types.js').Section} section
 */
export function articleColumn(section) {
  if (section.layout?.article !== true) return false;
  const boxes = values(section.layout.frames?.wide?.places ?? {});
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
