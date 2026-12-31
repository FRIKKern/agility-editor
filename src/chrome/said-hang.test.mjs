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
const LONG = 'Moved Heading “Before you go” to block 3 of 9.';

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

test('what has no room in the row hangs under it, and the next one that has goes back', async () => {
  const { say } = place(), long = LONG;
  assert.deepEqual([await say('Saved.'), await say(long), await say(long, 'Moved to block 3.'), await say('')],
    [undefined, '', undefined, undefined]);
});

test('on a phone everything does, and nothing is there when nothing is said', async () => {
  const { said, say } = place();
  said.setAttribute('data-own', '');
  assert.deepEqual([await say('Saved.'), await say('')], ['', undefined]);
});

test('words with a button hang when both have no room in one row', async () => {
  const { offer, say } = place();
  offer.hidden = false;
  assert.deepEqual([await say('The page is blank again.'), await say('Blank.')], ['offers', undefined]);
});

test('a hint nobody asked for stands in the row or isn’t drawn, and on a phone it has a place of its own', async () => {
  const { said, line, box, p, say } = place(), long = 'Page not checked yet. Click the text to write.';
  box.toggleAttribute('data-hint', true);
  const drawn = async (/** @type {string} */ words, short = '') => [await say(words, short),
    line.style.visibility === 'hidden'];
  const lines = () => p.style.whiteSpace === 'pre-line' ? 2 : 1;
  assert.deepEqual([await drawn(long), await drawn(long, 'Page not checked yet'), lines()],
    [[undefined, true], [undefined, false], 1]);
  assert.deepEqual([await drawn('1 problem on Web\nmore in Proof'), lines()], [[undefined, false], 2]);
  assert.deepEqual([await drawn('2 differences from Web'), lines(), await drawn(long)],
    [[undefined, false], 2, [undefined, true]]);
  box.toggleAttribute('data-hint', false);
  p.removeAttribute('style'); // an answer has a box of its own
  assert.deepEqual(await drawn(LONG), ['', false], 'an answer hangs');
  box.toggleAttribute('data-hint', true);
  said.toggleAttribute('data-own', true);
  assert.deepEqual([await drawn(long), lines()], [['', false], 1], 'and there it takes the lines it needs');
});

test('a panel that writes what already stands there, as in every frame of a scroll, moves nothing', async () => {
  for (const own of [true, false]) {
    const { said, offer, box, say } = place();
    said.toggleAttribute('data-own', own);
    box.dataset.kind = 'answer';
    assert.equal(await say(LONG), '');
    let records = 0;
    const { MutationObserver } = /** @type {any} */ (said.ownerDocument.defaultView);
    new MutationObserver((/** @type {unknown[]} */ all) => { records += all.length; })
      .observe(said, { attributeFilter: ['data-hang'] });
    for (let i = 0; i < 12; i++) {
      offer.hidden = true;
      box.dataset.kind = 'answer';
      await soon();
    }
    assert.deepEqual([records, said.dataset.hang], [0, ''], own ? 'on a phone' : 'in a wide window');
    offer.hidden = false;
    await soon();
    assert.equal(said.dataset.hang, 'offers', 'a button that comes is seen');
  }
});

test('the same words hang when they come to stand, in larger letters', async () => {
  const { said, box, p, say } = place();
  // 13 px as an answer, 14 px as what stands (writing-page.css).
  Object.defineProperty(p, 'scrollWidth', { get: () => (box.dataset.kind === 'stands' ? 210 : 195) });
  box.dataset.kind = 'answer';
  assert.equal(await say('Uploading the photo.'), undefined);
  box.dataset.kind = 'stands';
  await soon();
  assert.equal(said.dataset.hang, '');
  box.dataset.kind = 'answer';
  await soon();
  assert.equal(said.dataset.hang, undefined);
});
