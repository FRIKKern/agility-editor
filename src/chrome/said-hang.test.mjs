// A message that has no room in the row at the top hangs whole under it: words that would be cut, more than one line,
// and on a phone all of them. A button that comes with the words makes the place Tab's too (standalone-header.js).
// A hint nobody asked for never hangs over the text: it takes one line in the row or two, and without room for those it
// isn't drawn.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { hangWhatIsLong } from './said-hang.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function place() {
  const { window: win } = new JSDOM('<div id=said><div id=line><div data-fits><p></p>'
    + '<ui-button aria-label="Undo reset" hidden></ui-button></div></div></div>'), doc = win.document;
  const find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  const said = find('#said'), p = find('p'), offer = find('ui-button');
  // Ten px a letter in 200 px, and a button that has no room beside them goes under the words. Two lines are as high as
  // the row, 16 px each.
  const drawn = () => {
    const words = p.dataset.said ?? p.textContent ?? '';
    if (p.style.whiteSpace !== 'pre-line') return [words];
    return words.split('\n').flatMap((part) => part.split(' ').reduce((/** @type {string[]} */ lines, word) => {
      const last = lines.at(-1);
      return last !== undefined && `${last} ${word}`.length <= 20 ? [...lines.slice(0, -1), `${last} ${word}`]
        : [...lines, word];
    }, []));
  };
  Object.defineProperties(p, { clientWidth: { value: 200 }, offsetHeight: { get: () => drawn().length * 16 },
    scrollWidth: { configurable: true, get: () => Math.max(...drawn().map((line) => line.length)) * 10 } });
  Object.defineProperty(find('#line'), 'offsetHeight', { get: () => (offer.hidden ? 20
    : (p.textContent ?? '').length > 10 ? 60 : 36) });
  hangWhatIsLong({ doc, said });
  const say = async (/** @type {string} */ words, short = '') => {
    p.textContent = words;
    if (short) p.dataset.said = short; else delete p.dataset.said;
    await soon();
    return said.dataset.hang;
  };
  return { said, offer, line: find('#line'), box: find('[data-fits]'), p, say };
}

test('words with a button hang when both have no room in one row', async () => {
  const { offer, say } = place();
  offer.hidden = false;
  assert.deepEqual([await say('The page is blank again.'), await say('Blank.')], ['offers', undefined]);
});
