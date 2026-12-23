// The blocks that hold a page back from being published: readers would get the words their template started with, or a
// link to its example address. Nothing hides them; a publish waits until each is written over or deleted. Words that an
// author writes and that are exactly a template's count too: nothing tells the two apart.
import { isRichBody, isRichParagraph } from '../model/block-words.js';
import { typeName } from '../model/block-type-name.js';
import { boundField, boundSlots, fieldTitle, readerState } from '../model/bound-display.js';
import { paragraphRuns } from '../model/paragraph-runs.js';
import { withoutStop } from '../model/short-label.js';
import { itemDraft } from './list-content.js';
import { starterHits, starterNotes } from './starter-words.js';

/** @typedef {{ section?: any, fields?: any, values?: any }} Page */
/** `words`: the first of the block's starter words, '' when only its link is left. `link`: its link is the example
 * address. `field`: the field to open for it. `next`: what the author can do. `filled`: it stands in a block filled
 * from a document field, and is the field's own or not. `kind`: the block's type, in words.
 * @typedef {{ id: string, name: string, kind: string, words: string, link: boolean, field?: string, next: string,
 *   filled?: 'field' | 'block' }} Starter */
/** As `toFix` of a refused save. @typedef {{ text: string, blocks: { id: string, name: string, field?: string }[] }}
 * Fix */

// No template and no field holds it.
const PROBE = '\u0000probe';
/** Slots with a field of their own in the panel, also while the block's other words come from a document field. */
const OWN = ['title', 'label', 'attribution', 'caption', 'question', 'href'];
const WRITE = 'Write something else there', GIVE = 'Give the link an address of its own';

/** Whether the words can be written over in the editor: not rich words that it only shows, nor an item below another.
 * @param {any} block as stored @param {{ slot: string, index: number }} hit */
function writable(block, { slot, index }) {
  if (slot === 'below') return false;
  if (slot === 'items') return !itemDraft(block.items?.[index]).rich;
  if (slot !== 'text') return true;
  if (block.type === 'paragraph') return !isRichParagraph(block) || Boolean(paragraphRuns(block.text ?? block.content));
  return !isRichBody(block);
}

/** What can be done about what is left of the template in the block, and what that is. In a block filled from a field,
 * it may be the field's, or be locked, and the block can't be deleted. What can be changed here comes first.
 * @param {any} shown the block as readers see it @param {any} block as stored @param {any} doc @param {any} fields
 * @param {boolean} alone the page's only block @returns {Omit<Starter, 'id' | 'name' | 'kind'>} */
function wayOut(shown, block, doc, fields, alone) {
  const hits = starterHits(shown, doc, fields), field = boundField(block);
  const said = (/** @type {{ slot: string, value: string } | undefined} */ hit) =>
    hit && hit.slot !== 'href' ? withoutStop(hit.value.trim()) : '';
  if (!field) {
    const words = said(hits[0]), link = hits.at(-1)?.slot === 'href';
    if (hits.some((hit) => !writable(block, hit))) {
      return { words, link, next: `Its words can’t be changed here. ${
        alone ? 'Add another block, then delete this one' : 'Delete the block'}.` };
    }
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
    return { words, link, filled: 'block', next: `The block is filled from ${from}. Stop filling it, then ${
      link ? 'give the link an address of its own' : 'write something else there'}.` };
  }
  return { words, link, filled: 'field', next: link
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
      return { id: blockId, name, kind: typeName(block.type), ...wayOut(now, block, doc, fields, stored.length === 1) };
    });
  } catch { return []; }
}

const ADDRESS = 'the example address, https://example.com/';
/** What the author is told, or null when there are none. `short`: what is wrong, in the one line that the bar keeps
 * free on a phone; the press has gone to the block. `note`: only how many. @param {Starter[]} found */
export function starterStop(found) {
  if (!found.length) return null;
  const [{ words, link, name, kind, filled, next }] = found, one = found.length === 1;
  const count = `${found.length} ${one ? 'block' : 'blocks'}`, has = one ? 'has' : 'have';
  const said = found.some((each) => each.words), linked = found.some((each) => each.link);
  // A block with both, or some with the one and some with the other.
  const and = found.every((each) => each.words && each.link) ? 'and' : 'or';
  const kinds = !linked ? 'starter words' : said ? `starter words ${and} the example address` : 'the example address';
  const first = words ? `“${words}”${link ? ', and its link leads to the example address' : ''}` : name;
  const what = !one ? `${count} still have ${kinds}. The first ${words ? `says ${first}` : `is ${name}: it leads to ${
    ADDRESS}`}` : words ? `${count} still has starter words: ${first}` : `${name} still leads to ${ADDRESS}`;
  return { what: `${what}. ${next}`, short: `${short()}.`,
    note: `${!said ? 'Example address' : linked ? `Starter words ${and} link` : 'Starter words'} in ${count}` };

  function short() {
    if (one && filled === 'field') return words ? '1 block has starter words from a field'
      : `${kind} gets example.com from a field`;
    if (one && filled) return words ? '1 filled block has starter words' : `Filled ${kind} links to example.com`;
    if (!said) return one ? `${kind} links to example.com` : `${count} link to example.com`;
    return `${count} ${has} starter words${linked ? ` ${and} link` : ''}`;
  }
}

/** The same as an error's `toFix`. @param {Page} page @returns {Fix | null} */
export function starterFix(page) {
  const found = starterBlocks(page), stop = starterStop(found);
  return stop && { text: stop.what,
    blocks: found.map(({ id, name, field }) => ({ id, name, ...(field && { field }) })) };
}
