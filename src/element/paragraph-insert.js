// The steps that put written paragraphs after a block.
import { mint, reservedNames } from '../core/block-template-ids.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */

/** Open a row at the paragraph's own column and width. Derived frames stay derived, and unplaced prose still
 * flows in reading order. In a free row we needn't disturb a neighbouring column or any block below it.
 * @param {Section} section @param {string} afterId @param {string[]} texts @param {EditorOp[]} ops */
export function insertParagraphs(section, afterId, texts, ops) {
  const used = reservedNames({ section, doc: {}, schema: { type: 'page', fields: [] } });
  const ids = texts.map(() => mint(used, 'paragraph'));
  // A split in the unwritten draft inserts both halves. Chain them in the same history step.
  texts.forEach((text, i) => ops.push({
    op: 'insert-after', afterId: i ? ids[i - 1] : afterId, block: { type: 'paragraph', id: ids[i], text },
  }));
  for (const [frame, { places }] of Object.entries(section.layout.frames)) {
    if (!places || !Object.hasOwn(places, afterId)) continue;
    const [, left, end, right] = places[afterId].area;
    const entries = Object.entries(places);
    // A box already crossing the break in this column must remain intact.
    let row = end;
    for (const [, { area: [top, x, bottom, y] }] of entries.sort((a, b) => a[1].area[0] - b[1].area[0])) {
      if (top < row && row < bottom && x < right && left < y) row = bottom;
    }
    const next = entries.find(([, { area: [top, x, , y] }]) => top >= row && x < right && left < y);
    const shift = next ? row + ids.length - next[1].area[0] : 0;
    if (shift > 0) {
      for (const [other, { area: [top, x, bottom, y] }] of entries) {
        if (top >= row) ops.push({ op: 'place', frame, id: other, area: [top + shift, x, bottom + shift, y] });
      }
    }
    ids.forEach((id, i) => ops.push({ op: 'place', frame, id, area: [row + i, left, row + i + 1, right] }));
  }
  return ids;
}
