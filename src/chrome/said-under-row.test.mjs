// What isn't written can be read on a phone while a text is open, on Agility's own page: the place for messages then
// stands beside Undo and Redo, with 234 px, and what has no room there hangs under the row, with 366 px. Two messages
// always hang, so their words are fitted to the room there. The author's own words hang too, and are never cut.
// The widths are those of Chrome at 390 px on GitHub, in dev-refused-words.test.mjs. No browser here.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { hangWhatIsLong } from './said-hang.js';
import { putSaid, saidPlace, sayIn, stopSaid } from './said-place.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const LETTER = 6.57, ROW = 234, UNDER = 366;
const SHORT = 'Not written: “C”.', WHOLE = `${SHORT} The page waits for an answer.`;
const LONG = 'The app could not store the change, because the page is being published right now. Try again later.';
const drawn = (/** @type {any} */ node) => node.dataset.said ?? node.textContent;

/** @param {any} t @param {boolean} [own] whether it is Agility's own page, with the row */
function open(t, own = true) {
  const { window } = new JSDOM('<nav></nav><main><div data-slot="agility-bar"></div></main>');
  const { document } = window, editor = document.querySelector('main');
  const line = /** @type {HTMLElement} */ (saidPlace(editor)), said = /** @type {HTMLElement} */ (line.parentElement);
  t.after(() => { stopSaid(editor); window.close(); });
  if (own) document.querySelector('nav').append(said);
  const hung = () => said.hasAttribute('data-hang'), room = () => hung() ? UNDER : ROW;
  const long = (/** @type {any} */ node) => drawn(node).length * LETTER;
  // In the row a message is kept on one line, but for an error (writing-page.css).
  const one = (/** @type {any} */ node) => own && !hung() && node.parentElement.hasAttribute('data-fits');
  const high = (/** @type {any} */ node) => one(node) ? 20 : 20 * Math.ceil(long(node) / room());
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: { get: room },
    scrollWidth: { get() { return this.localName === 'p' && one(this) ? Math.max(long(this), room()) : room(); } },
    offsetHeight: { get() {
      if (this.localName === 'p') return high(this);
      const all = this === line ? [...line.querySelectorAll('div:not([hidden]) > p')] : [];
      return all.reduce((sum, p) => sum + high(p), 0);
    } } });
  const real = window.getComputedStyle.bind(window);
  window.getComputedStyle = (/** @type {any} */ node) => node === said ? { minHeight: '20px' } : real(node);
  const put = (/** @type {any} */ kind, how = {}) => {
    const node = document.createElement('p');
    ok(putSaid(editor, [node], kind, how));
    return node;
  };
  const error = put('error'), words = put('answer', { fits: true });
  words.setAttribute('data-words', '');
  if (own) hangWhatIsLong({ doc: document, said });
  return { error, words, hung, seen: () => [error, words].map((node) => !node.parentElement.hidden) };
}

for (const why of ['no', LONG]) for (const first of ['error', 'words']) {
  const long = why === LONG ? 'long' : 'short';
  test(`a ${long} error and what isn’t written, the ${first} first: both are whole`, async (t) => {
    const p = open(t), fail = () => { p.error.textContent = why; };
    if (first === 'error') fail(); else sayIn(p.words, WHOLE, { short: SHORT });
    await pause();
    if (first === 'error') sayIn(p.words, WHOLE, { short: SHORT }); else fail();
    await pause();
    deepEqual([p.seen(), p.hung()], [[true, true], true]);
    deepEqual([drawn(p.error), drawn(p.words)], [why, WHOLE]);
    // Alone it goes back in the row, in as many words as there is room for.
    p.error.textContent = '';
    await pause();
    deepEqual([p.seen(), p.hung(), drawn(p.words)], [[false, true], false, SHORT]);
  });
}

for (const letters of ['we pack the boat at six', 'we pack the boat at six and leave before anyone else is awake']) {
  test(`“${letters}” hangs under the row, and none of it is cut`, async (t) => {
    const p = open(t), short = `Not written: “${letters}”.`;
    sayIn(p.words, `${short} The text it was for is gone.`, { short });
    await pause();
    deepEqual([drawn(p.words), p.hung()], [short, true]);
  });
}

test('in an app, where nothing hangs, both have the room of the bar', async (t) => {
  const p = open(t, false);
  p.error.textContent = 'no';
  sayIn(p.words, WHOLE, { short: SHORT });
  await pause();
  deepEqual([p.seen(), drawn(p.words)], [[true, true], SHORT]);
  equal(p.hung(), false);
});

test('in an app, few lost words are whole, and many keep their last ones: the reason goes first', async (t) => {
  const p = open(t, false), named = (/** @type {string} */ words) => `Not written: “${words}”.`;
  const says = async (/** @type {string} */ words) => {
    sayIn(p.words, `${named(words)} The text was no longer open.`, { short: named(words) });
    await pause();
    return drawn(p.words);
  };
  equal(await says('by one'), named('by one'));
  equal(await says('we pack the boat at six and leave'), named('we pack the boat at six and leave'));
  equal(await says('hot dog … not … now, and all of us'), named('hot dog … not … now, and all of us'));
  const twelve = 'we pack the boat at six and leave before anyone else is';
  equal(await says(twelve), named(twelve));
  equal(await says(`${twelve} awake`), named('…else is awake'));
  // Any white space parts two words, also two of them, and what is shown and read out has it as the author wrote it.
  for (const gap of ['  ', '\t', '\u00a0', '\n']) {
    const spaced = `We must not${gap}go home until the last train has left town`;
    equal(await says(spaced), named(spaced));
    equal(await says(`${spaced} now`), named('…has left town now'));
    equal(p.words.textContent, `${named(`${spaced} now`)} The text was no longer open.`);
  }
  // Of a block's name the first words stay, as before.
  p.words.removeAttribute('data-words');
  sayIn(p.words, 'Deleted “We pack the boat at six and leave”.', {});
  await pause();
  equal(drawn(p.words), 'Deleted “We pack the boat at six…”.');
});

test('letters typed with no text open are the author’s own words too: whole under the row, and the last in an app',
  async (t) => {
    const letters = 'we pack the boat at six and leave before anyone else is awake';
    const said = (/** @type {string} */ words) => `“${words}” was not written: no text is open.`;
    const all = `${said(letters)} Choose a text and press Enter to write.`;
    for (const own of [true, false]) {
      const p = open(t, own);
      p.words.removeAttribute('data-words');
      sayIn(p.words, all, { short: said(letters), lost: true });
      await pause();
      deepEqual([drawn(p.words), p.hung(), p.words.textContent],
        [said(own ? letters : '…before anyone else is awake'), own, all]);
    }
  });
