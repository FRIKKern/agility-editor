// A message that is cut short in the row at the top offers the whole of itself to a press, and to the keyboard where
// words are out of sight. What brings a button with it is never cut: it hangs under the row.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { offerWhole } from './said-whole.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function place() {
  const { window: win } = new JSDOM('<div id=said><div><div data-fits><p></p><ui-button hidden></ui-button></div></div>'
    + '</div>'), doc = win.document;
  const find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  const said = find('#said'), p = find('p'), box = find('[data-fits]'), offer = find('ui-button');
  // Ten px a letter, in 200 px; a button that has no room goes under the words.
  Object.defineProperties(p, { clientWidth: { value: 200 },
    scrollWidth: { get: () => (p.dataset.said ?? p.textContent ?? '').length * 10 } });
  p.getClientRects = () => /** @type {any} */ ([1]);
  box.getBoundingClientRect = () => /** @type {DOMRect} */ ({ height: (p.textContent ?? '').length > 10 ? 60 : 36 });
  offerWhole({ doc, said });
  const open = /** @type {HTMLButtonElement} */ (find('[data-slot=agility-said-open]'));
  const whole = find('[data-slot=agility-said-whole]');
  const say = async (/** @type {string} */ words, short = '') => {
    p.textContent = words;
    if (short) p.dataset.said = short; else delete p.dataset.said;
    await soon();
    return [!open.hidden, open.tabIndex];
  };
  return { win, said, offer, open, whole, say };
}

test('a press gives the whole message, and Tab stops only where words are out of sight', async () => {
  const { win, open, whole, say } = place(), long = 'Moved Heading “Before you go” to block 3 of 9.';
  assert.deepEqual(await say('Saved.'), [false, -1]);
  assert.deepEqual(await say(long, 'Moved. Block 3 of 9.'), [true, -1], 'the same in fewer words');
  assert.deepEqual(await say(long), [true, 0], 'cut at its end');
  assert.equal(open.getAttribute('aria-label'), 'Show the whole message');
  whole.dispatchEvent(Object.assign(new win.Event('beforetoggle'), { newState: 'open' }));
  assert.equal(whole.textContent, long);
  assert.deepEqual(await say(''), [false, -1]);
});

test('on a phone, where it has a line of its own, nothing is offered', async () => {
  const { said, say } = place();
  said.setAttribute('data-own', '');
  assert.deepEqual(await say('Words that need more than one line there.'), [false, 0]);
});

test('words with a button hang under the row when both have no room in it', async () => {
  const { said, offer, say } = place();
  offer.hidden = false;
  assert.deepEqual([(await say('The page is blank again.'))[0], said.hasAttribute('data-hang')], [false, true]);
  await say('Blank.');
  assert.equal(said.hasAttribute('data-hang'), false);
});
