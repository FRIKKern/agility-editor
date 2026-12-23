// A phone page with an order of its own, in an app: View says so on the phone page, tells how it differs in both
// layouts, and has the one press back. Its place is empty when there is nothing to follow.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { fitWords } from '../src/chrome/said-fit.js';
import { columnsPage } from '../test-support/columns-page.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { document, HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });

/** Two columns; on the phone the quote is the second block, or `beside` the first picture too. */
function page(beside = false) {
  const section = columnsPage(2), { places } = section.layout.frames.compact;
  const ids = section.blocks.map((/** @type {any} */ { id }) => id).filter((/** @type {string} */ id) => id !== 'quote');
  ids.splice(1, 0, 'quote');
  ids.forEach((/** @type {string} */ id, /** @type {number} */ i) => { places[id].area = [i + 1, 1, i + 2, 9]; });
  if (beside) {
    places.quote.area = [2, 5, 3, 9];
    places.c0p.area = [2, 1, 3, 5];
  }
  return section;
}
/** @param {any} t @param {any} section */
async function open(t, section) {
  const host = document.body.appendChild(document.createElement('div'));
  const app = await mountAgilityEditor(host, { section });
  t.after(() => { app.destroy(); host.remove(); });
  const field = /** @type {HTMLElement} */ (host.querySelector('[data-slot=agility-phone-order]'));
  return { app, host, field, view: /** @type {HTMLElement} */ (host.querySelector('[data-slot=agility-view] button')),
    there: () => field.style.display !== 'none',
    words: () => [...field.querySelectorAll('p')].filter(({ hidden }) => !hidden).map(({ textContent }) => textContent),
    press: () => /** @type {HTMLElement} */ (field.querySelector('[data-slot=button]')).click(),
    note: () => host.querySelector('[data-slot=agility-key-note]')?.textContent };
}

test('View says it on the phone page alone, and its last place has the words and the press in both', async (t) => {
  const { app, host, field, view, there, words, press, note } = await open(t, page());
  const own = 'The phone page has its own order. Paragraph “quote” is block 2 there, and block 8 on the wide page.';
  for (const [size, says] of /** @type {const} */ ([['wide', 'View'], ['compact', 'View: own order']])) {
    app.setViewport(size);
    assert.deepEqual([view.textContent, there(), words()], [says, true, [own]], size);
  }
  assert.ok(host.querySelector('[data-slot=agility-viewport-tools]')?.lastElementChild === field, 'the last there');
  const button = field.querySelector('ui-button'), text = field.querySelector('p');
  assert.equal(button?.getAttribute('aria-label'), 'Follow the wide page');
  assert.ok(field.querySelector('[data-slot=button]')?.getAttribute('aria-describedby')?.split(' ')
    .includes(text?.id ?? ''));
  app.setViewport('wide');
  const { section } = app.editor;
  press();
  assert.deepEqual([there(), view.textContent, note()],
    [false, 'View', 'The phone page follows the wide page again. 1 block moved.']);
  assert.ok(document.activeElement === view, 'focus stays at View');
  assert.deepEqual(app.editor.section?.layout.frames.wide, section?.layout.frames.wide);
  app.setViewport('compact');
  assert.equal(view.textContent, 'View');
  app.undo();
  assert.deepEqual([view.textContent, there(), app.editor.section], ['View: own order', true, section]);
});

test('what it does to blocks beside each other is told where there are any, and only there', async (t) => {
  const { words } = await open(t, page(true));
  assert.equal(words()[1],
    'Blocks that stand beside or on top of each other on the phone will stand one below the other.');
});

test('a page that follows has no such place, and test text, a width and guides come first', async (t) => {
  const same = await open(t, columnsPage(2));
  assert.deepEqual([same.there(), same.view.textContent], [false, 'View']);
  same.app.setViewport('compact');
  assert.equal(same.view.textContent, 'View');
  const { app, view, there } = await open(t, page());
  app.setViewport('compact');
  app.setViewport(430);
  assert.match(view.textContent ?? '', /^View: 430 px, own order$|^View: own order$/);
  app.editor.setAttribute('readonly', '');
  assert.equal(there(), true, 'told also where nothing can be changed');
  assert.ok(app.editor.querySelector('[data-slot=agility-phone-order] ui-button')?.hasAttribute('disabled'));
});

test('where the page is also read in another order than it stands, one press in View puts both right', async (t) => {
  const section = page(), { places } = section.layout.frames.wide;
  [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
  const { app, view, there, words, press, note } = await open(t, section);
  app.setViewport('compact');
  assert.deepEqual([view.textContent, there(), words()], ['View: own order', true, ['The phone page has its own order. '
    + 'Email also has Paragraph “quote” in another place than you see it on the wide page. This puts both right.']]);
  press();
  assert.deepEqual([there(), note()], [false, 'The phone page and Email follow the wide page again.']);
});

test('the button stands beside the words only where both have room on one line', () => {
  const line = document.createElement('div');
  line.innerHTML = '<p></p><ui-button data-beside><span data-slot="button">Follow the wide page</span></ui-button>';
  const [words, beside] = /** @type {HTMLElement[]} */ ([...line.children]), drawn = beside.children[0];
  let below = false;
  // As in a browser: the button's own element has no box, and all of its numbers are 0.
  Object.assign(words, { getBoundingClientRect: () => ({ top: 8, bottom: 28 }) });
  Object.assign(drawn, { getBoundingClientRect: () => ({ top: below ? 32 : 0, bottom: below ? 68 : 36 }) });
  for (const now of [false, true, false]) {
    below = now;
    fitWords(words, 'Moved to block 9 of 9.', {}, 20);
    assert.equal(beside.style.display, now ? 'none' : '');
    assert.equal(words.textContent, 'Moved to block 9 of 9.');
  }
});
