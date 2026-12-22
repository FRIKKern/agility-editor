// The blocks that hold a page back from being published: readers would get the words their template started with, or a
// link to its example address. Nothing hides them; a publish waits until each is written over or deleted. Words that an
// author writes and that are exactly a template's count too: nothing tells the two apart.
import { boundField, boundSlots, fieldTitle, readerState } from '../model/bound-display.js';
import { withoutStop } from '../model/short-label.js';
import { starterHits, starterNotes } from './starter-words.js';

/** @typedef {{ section?: any, fields?: any, values?: any }} Page */
/** `words`: the first of the block's starter words, '' when only its link is left. `link`: its link is the example
 * address. `field`: the field to open for it. `next`: what the author can do.
 * @typedef {{ id: string, name: string, words: string, link: boolean, field?: string, next: string }} Starter */
/** As `toFix` of a refused save. @typedef {{ text: string, blocks: { id: string, name: string, field?: string }[] }}
 * Fix */

// No template and no field holds it.
const PROBE = '\u0000probe';
/** Slots with a field of their own in the panel, also while the block's other words come from a document field. */
const OWN = ['title', 'label', 'attribution', 'caption', 'question', 'href'];
const WRITE = 'Write something else there', GIVE = 'Give the link an address of its own';

/** What can be done about what is left of the template in the block, and what that is. In a block filled from a field,
 * it may be the field's, or be locked, and the block can't be deleted. What can be changed here comes first.
 * @param {any} shown the block as readers see it @param {any} block as stored @param {any} doc @param {any} fields
 * @param {boolean} alone the page's only block @returns {Omit<Starter, 'id' | 'name'>} */
function wayOut(shown, block, doc, fields, alone) {
  const hits = starterHits(shown, doc, fields), field = boundField(block);
  const said = (/** @type {{ slot: string, value: string } | undefined} */ hit) =>
    hit && hit.slot !== 'href' ? withoutStop(hit.value.trim()) : '';
  if (!field) {
    const words = said(hits[0]), link = hits.at(-1)?.slot === 'href';
    const what = !link ? WRITE : words ? `${WRITE}, and give the link an address of its own` : GIVE;
    return { words, link, ...(link && !words && { field: 'href' }),
      next: `${what}${alone ? '' : ', or delete the block'}.` };
  }
  const free = hits.find(({ slot }) => OWN.includes(slot) && !boundSlots(block, [slot]).has(slot));
  const hit = free ?? hits[0], link = hit?.slot === 'href', words = said(hit);
  if (free) return { words, link, ...(link && { field: 'href' }), next: `${link ? GIVE : WRITE}.` };
  // With another value in the field, what is the block's own is still there.
  const own = starterHits({ ...block, binding: { ...block.binding, fallback: PROBE } }, {}, fields);
  const from = `“${fieldTitle(field, fields)}”`;
  if (own.some(({ slot, value }) => slot === hit.slot && value === hit.value)) {
    return { words, link, next: `The block is filled from ${from}. Stop filling it, then ${
      link ? 'give the link an address of its own' : 'write something else there'}.` };
  }
  return { words, link, next: link
    ? `The address comes from ${from}. Change it there, or stop filling the block and give the link another.`
    : `The words come from ${from}. Change them there, or stop filling the block and write something else.` };
}

/** The blocks readers see with a template's words or its link in them, in the page's order. Never throws.
 * @param {Page} page @returns {Starter[]} */
export function starterBlocks({ section, fields, values }) {
  try {
    const shown = readerState(section, fields, values), doc = shown.context.doc;
    /** @type {any[][]} */ const [seen, stored] = [shown.section?.blocks ?? [], section?.blocks ?? []];
    return starterNotes(seen, doc, fields).map(({ blockId, name }) => {
      const [now, block] = [seen, stored].map((list) => list.find((each) => String(each?.id) === blockId));
      return { id: blockId, name, ...wayOut(now, block, doc, fields, stored.length === 1) };
    });
  } catch { return []; }
}

const ADDRESS = 'the example address, https://example.com/';
/** What the author is told, or null when there are none. `short`: for little room. `note`: only how many.
 * @param {Starter[]} found */
export function starterStop(found) {
  if (!found.length) return null;
  const [{ words, link, name, next }] = found, one = found.length === 1;
  const count = `${found.length} ${one ? 'block' : 'blocks'}`;
  const kinds = [found.some((each) => each.words) && 'starter words', found.some((each) => each.link)
    && 'the example address'].filter(Boolean).join(' or ');
  const first = words ? `“${words}”${link ? ', and its link leads to the example address' : ''}` : name;
  const what = !one ? `${count} still have ${kinds}. The first ${words ? `says ${first}` : `is ${name}: it leads to ${
    ADDRESS}`}` : words ? `${count} still has starter words: ${first}` : `${name} still leads to ${ADDRESS}`;
  return {
    what: `${what}. ${next}`,
    short: words ? `${count} with ${kinds}: “${words}”. ${next}` : `${name} leads to the example address. ${next}`,
    note: `${!found.some((each) => each.words) ? 'Example address'
      : found.some((each) => each.link) ? 'Starter words or link' : 'Starter words'} in ${count}`,
  };
}

/** The same as an error's `toFix`. @param {Page} page @returns {Fix | null} */
export function starterFix(page) {
  const found = starterBlocks(page), stop = starterStop(found);
  return stop && { text: stop.what,
    blocks: found.map(({ id, name, field }) => ({ id, name, ...(field && { field }) })) };
}
