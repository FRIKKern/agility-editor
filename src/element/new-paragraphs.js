// Where a new paragraph goes on the page: below the one it comes after, in the same column.
import { textField } from '../canvas/text-host.js';
import { mint, reservedNames } from '../core/block-template-ids.js';
import { starterWords } from '../core/starter-words.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { storedWords } from '../model/word-keys.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @typedef {import('../model/paragraph-runs.js').Run} Run */

/** Open a row at the paragraph's own column and width. Derived frames stay derived, and unplaced prose still
 * flows in reading order. In a free row we needn't disturb a neighbouring column or any block below it.
 * @param {Section} section @param {string} afterId @param {(string | Run[])[]} texts words, or with their marks
 * @param {EditorOp[]} ops */
export function insertParagraphs(section, afterId, texts, ops) {
  const used = reservedNames({ section, doc: {}, schema: { type: 'page', fields: [] } });
  const ids = texts.map(() => mint(used, 'paragraph'));
  // A split in the unwritten draft inserts both halves. Chain them in the same history step.
  texts.forEach((text, i) => ops.push({
    op: 'insert-after', afterId: i ? ids[i - 1] : afterId, block: { type: 'paragraph', id: ids[i],
      ...(typeof text === 'string' ? { text } : { content: portableParagraph(text) }) },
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
  return ids[ids.length - 1];
}

/** The paragraph right below heading `id`, in its own column, if it still waits for the author's words.
 * @param {Section} section @param {string} id */
export function waiting({ blocks, layout }, id) {
  const next = blocks[blocks.findIndex((b) => b.id === id) + 1], places = layout.frames.wide?.places;
  const [a, b] = [places?.[id]?.area, places?.[next?.id]?.area];
  if (next?.type !== 'paragraph' || next.binding != null || textField(next) !== 'text' || next.content != null
    || (a && b && (b[0] < a[2] || a[3] <= b[1] || b[3] <= a[1]))) return null;
  return !storedWords(next, 'text').words?.trim() || starterWords(next).size ? next : null;
}

/** A new paragraph below block `id` has no block yet. When that one is deleted, nobody has deleted the paragraph: it
 * goes on below the block that stood above.
 * @param {ReturnType<typeof import('./controller.js').createController>} ctrl @param {string} id
 * @param {(to: string) => void} moved
 * @returns {() => boolean} whether it has a block to stand below */
export function standsBelow(ctrl, id, moved) {
  const { page } = ctrl.history(), now = () => ctrl.rawSection?.blocks.map((block) => block.id) ?? [];
  let ids = now();
  return () => {
    if (page !== ctrl.history().page) return false;
    const there = now(), to = ids.slice(0, ids.indexOf(id) + 1).findLast((each) => there.includes(each));
    if (to === undefined) return false;
    ids = there;
    if (to !== id) moved(id = to);
    return true;
  };
}
