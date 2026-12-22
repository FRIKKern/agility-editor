// The blocks that hold a page back from being published: readers would get the words their template started with. The
// words are the content of the block, so nothing hides them; a publish waits until each is written over or deleted.
// Words that an author writes and that are exactly a template's count too: nothing tells the two apart.
import { readerState } from '../model/bound-display.js';
import { withoutStop } from '../model/short-label.js';
import { starterNotes, starterWords } from './starter-words.js';

/** @typedef {{ section?: any, fields?: any, values?: any }} Page */
/** `words`: the first of the block's starter words. @typedef {{ id: string, name: string, words: string }} Starter */
/** As `toFix` of a refused save. @typedef {{ text: string, blocks: { id: string, name: string }[] }} Fix */

/** The blocks readers see with starter words in them, in the page's order. A link that is still the template's is no
 * words, and Check page names it. Never throws. @param {Page} page @returns {Starter[]} */
export function starterBlocks({ section, fields, values }) {
  try {
    const shown = readerState(section, fields, values), doc = shown.context.doc;
    /** @type {any[]} */ const blocks = shown.section?.blocks ?? [];
    return starterNotes(blocks, doc, fields).flatMap(({ blockId, name, words }) => {
      const [first = ''] = words ? starterWords(blocks.find(({ id }) => id === blockId), doc, fields) : [];
      return words ? [{ id: blockId, name, words: withoutStop(first) }] : [];
    });
  } catch { return []; }
}

/** What the author is told, or null when there are none. `short`: for little room. `note`: only how many.
 * @param {Starter[]} found */
export function starterStop(found) {
  if (!found.length) return null;
  const [{ words }] = found, one = found.length === 1, count = `${found.length} ${one ? 'block' : 'blocks'}`;
  return {
    what: `${count} still ${one ? `has starter words: “${words}”` : `have starter words. The first says “${words}”`}. `
      + 'Write something else there, or delete the block.',
    short: `${count} with starter words: “${words}”. Write something else, or delete it.`,
    note: `Starter words in ${count}`,
  };
}

/** The same as an error's `toFix`. @param {Page} page @returns {Fix | null} */
export function starterFix(page) {
  const found = starterBlocks(page), stop = starterStop(found);
  return stop && { text: stop.what, blocks: found.map(({ id, name }) => ({ id, name })) };
}
