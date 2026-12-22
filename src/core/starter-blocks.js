// The blocks that hold a page back from being published: readers would get the words their template started with. The
// words are the content of the block, so nothing hides them; a publish waits until each is written over or deleted.
// Words that an author writes and that are exactly a template's count too: nothing tells the two apart.
import { boundField, boundSlots, fieldTitle, readerState } from '../model/bound-display.js';
import { withoutStop } from '../model/short-label.js';
import { starterHits, starterNotes } from './starter-words.js';

/** @typedef {{ section?: any, fields?: any, values?: any }} Page */
/** `words`: the first of the block's starter words. `next`: what the author can do about them.
 * @typedef {{ id: string, name: string, words: string, next: string }} Starter */
/** As `toFix` of a refused save. @typedef {{ text: string, blocks: { id: string, name: string }[] }} Fix */

// No template and no field holds it.
const PROBE = '\u0000probe';
/** Slots with a field of their own in the panel, also while the block's other words come from a document field. */
const OWN = ['title', 'label', 'attribution', 'caption', 'question'];

/** What can be done about the block's starter words, and which they are. In a block filled from a field, the words may
 * be the field's, or be locked, and the block can't be deleted. Those that can be written over here come first.
 * @param {any} shown the block as readers see it @param {any} block as stored @param {any} doc @param {any} fields
 * @param {boolean} alone the page's only block */
function wayOut(shown, block, doc, fields, alone) {
  const hits = starterHits(shown, doc, fields), field = boundField(block);
  if (!field) {
    return { value: hits[0].value, next: `Write something else there${alone ? '' : ', or delete the block'}.` };
  }
  const free = hits.find(({ slot }) => OWN.includes(slot) && !boundSlots(block, [slot]).has(slot));
  if (free) return { value: free.value, next: 'Write something else there.' };
  // With another value in the field, the block's own words are still there.
  const own = starterHits({ ...block, binding: { ...block.binding, fallback: PROBE } }, {}, fields);
  const [hit] = hits, from = `“${fieldTitle(field, fields)}”`;
  return own.some(({ slot, value }) => slot === hit.slot && value === hit.value)
    ? { value: hit.value, next: `The block is filled from ${from}. Stop filling it, then write something else there.` }
    : { value: hit.value, next: `The words come from ${from}. Change them there, or stop filling the block and write `
      + 'something else.' };
}

/** The blocks readers see with starter words in them, in the page's order. A link that is still the template's is no
 * words, and Check page names it. Never throws. @param {Page} page @returns {Starter[]} */
export function starterBlocks({ section, fields, values }) {
  try {
    const shown = readerState(section, fields, values), doc = shown.context.doc;
    /** @type {any[][]} */ const [seen, stored] = [shown.section?.blocks ?? [], section?.blocks ?? []];
    return starterNotes(seen, doc, fields).filter(({ words }) => words).map(({ blockId, name }) => {
      const [now, block] = [seen, stored].map((list) => list.find((each) => String(each?.id) === blockId));
      const { value, next } = wayOut(now, block, doc, fields, stored.length === 1);
      return { id: blockId, name, words: withoutStop(value.trim()), next };
    });
  } catch { return []; }
}

/** What the author is told, or null when there are none. `short`: for little room. `note`: only how many.
 * @param {Starter[]} found */
export function starterStop(found) {
  if (!found.length) return null;
  const [{ words, next }] = found, one = found.length === 1, count = `${found.length} ${one ? 'block' : 'blocks'}`;
  return {
    what: `${count} still ${one ? `has starter words: “${words}”` : `have starter words. The first says “${words}”`}. `
      + next,
    short: `${count} with starter words: “${words}”. ${next}`,
    note: `Starter words in ${count}`,
  };
}

/** The same as an error's `toFix`. @param {Page} page @returns {Fix | null} */
export function starterFix(page) {
  const found = starterBlocks(page), stop = starterStop(found);
  return stop && { text: stop.what, blocks: found.map(({ id, name }) => ({ id, name })) };
}
