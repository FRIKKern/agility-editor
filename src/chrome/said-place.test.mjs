// What stands in the bar's one place for words: the most important first, and what is covered comes back. What is in
// use is not covered, and what is covered is out of reach. One live region reads each message once.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { byTouch } from '../canvas/hands.js';
import { withShort } from './said-fit.js';
import { emptySaid, ORDER, putSaid, sayIn, stopSaid } from './said-place.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {any} t */
function open(t) {
  const { window } = new JSDOM('<main><div data-slot="agility-bar"><a>Undo</a></div><div tabindex="0"></div></main>');
  t.after(() => window.close());
  const { document } = window, editor = document.querySelector('main');
  /** Words of a kind, with a button. */
  const put = (kind, how) => {
    const words = document.createElement('p'), button = document.createElement('ui-button');
    button.tabIndex = 0;
    words.setAttribute('role', 'status');
    ok(putSaid(editor, [words, button], kind, how));
    return { words, button, seen: () => !words.parentElement.hidden };
  };
  const heard = [], aloud = document.querySelector('[data-slot=agility-said-aloud]');
  const listen = () => new window.MutationObserver(records => records.forEach(({ addedNodes }) =>
    addedNodes.forEach(node => heard.push(node.textContent))))
    .observe(document.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
  return { window, document, editor, put, heard, listen, aloud };
}

test('the first in order that has words is shown, and what it covered comes back', async t => {
  const { put } = open(t);
  // The last first: the order is not the one they come in.
  const parts = Object.fromEntries([...ORDER].reverse().map(kind => [kind, put(kind)]));
  const seen = async () => { await pause(); return ORDER.filter(kind => parts[kind].seen()); };
  deepEqual(await seen(), []);
  /** Words an app said no to stand beside all that goes before them, and nothing else does. */
  const alone = kind => ORDER.indexOf(kind) < ORDER.indexOf('unsaved') ? [kind, 'unsaved'] : [kind];
  for (const kind of [...ORDER].reverse()) {
    parts[kind].words.textContent = kind + ' words';
    // The way out of an error may be what an answer offers, as Undo reset.
    deepEqual(await seen(), kind === 'error' ? ['error', 'answer', 'unsaved'] : alone(kind));
  }
  parts.answer.button.hidden = true;
  deepEqual(await seen(), ['error', 'unsaved']);
  for (const kind of ORDER) {
    deepEqual(await seen(), alone(kind));
    parts[kind].words.textContent = '';
  }
  deepEqual(await seen(), []);
});

test('words an app said no to hide nothing, however new they are, and nothing hides them', async t => {
  const { put } = open(t), kinds = { error: 'error', field: 'fault', lost: 'fault', answer: 'answer',
    stands: 'stands', unsaved: 'unsaved' };
  const parts = Object.fromEntries(Object.entries(kinds).map(([name, kind]) => [name, put(kind)]));
  parts.lost.words.setAttribute('data-words', '');
  for (const [name, want] of Object.entries({ stands: ['stands'], answer: ['answer'], field: ['field'],
    lost: ['field', 'lost'], error: ['error', 'lost', 'answer'] })) {
    parts.unsaved.words.textContent = '';
    parts[name].words.textContent = name + ' words';
    await pause();
    const seen = () => Object.keys(parts).filter(each => parts[each].seen());
    deepEqual(seen(), want);
    // The answer has a button, as Undo reset, and is older.
    parts.unsaved.words.textContent = 'Not saved.';
    await pause();
    deepEqual(seen(), [...want, 'unsaved']);
  }
});

test('where there is little room an error keeps its reason, with every word of a name in it', t => {
  const { put } = open(t), { words } = put('answer', { fits: true });
  // Ten px a letter in 200 px, on one line.
  Object.defineProperties(words, { offsetHeight: { value: 20 }, clientWidth: { value: 200 },
    scrollWidth: { get: () => (words.dataset.said ?? words.textContent).length * 10 } });
  const text = 'Could not reset the page. The page is unchanged. “One two three four five six seven” is full.';
  const shown = text.replace('The page is unchanged. ', '');
  sayIn(words, text, { shown, whole: true });
  deepEqual([words.dataset.said, words.textContent], [shown, text]);
  sayIn(words, 'Moved Heading to block 3 of 9.', { short: 'Moved to 3.' });
  equal(words.dataset.said, 'Moved to 3.', 'any other message has its short form there');
});

test('of two answers the newest is shown, and all that stands is shown together', async t => {
  const { put } = open(t), [older, newer] = [put('answer'), put('answer')];
  newer.words.textContent = 'Moved.';
  await pause();
  older.words.textContent = 'Reset.';
  await pause();
  deepEqual([older.seen(), newer.seen()], [true, false]);
  const [fix, starts] = [put('stands'), put('stands')];
  fix.words.textContent = 'Must be fixed.';
  starts.words.textContent = 'Undo starts over.';
  await pause();
  deepEqual([older, fix, starts].map(part => part.seen()), [true, false, false]);
  older.words.textContent = newer.words.textContent = '';
  await pause();
  deepEqual([older, fix, starts].map(part => part.seen()), [false, true, true]);
});

test('a part with focus in it stays until the focus has left', async t => {
  const { document, put } = open(t), stands = put('stands'), note = put('answer');
  stands.words.textContent = 'Must be fixed.';
  await pause();
  stands.button.focus();
  sayIn(note.words, 'Moved.');
  deepEqual([stands.seen(), note.seen(), document.activeElement === stands.button], [true, true, true]);
  document.querySelector('[tabindex="0"]:not(ui-button)').focus();
  await pause(5);
  deepEqual([stands.seen(), note.seen()], [false, true]);
});

test('each message is read once: again when said again, and not when it comes back or is fitted anew', async t => {
  const { window, put, heard, listen } = open(t), stands = put('stands'), note = put('answer', { fits: true });
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { get: () => 20 });
  listen();
  stands.words.textContent = 'Undo starts over.';
  await pause(80);
  for (const text of ['Already at the top.', 'Already at the top.']) {
    sayIn(note.words, text);
    await pause(80);
  }
  sayIn(note.words, '');
  await pause(80);
  equal(stands.seen(), true, 'it is back');
  deepEqual(heard, ['Undo starts over.', 'Already at the top.', 'Already at the top.']);
  for (const { words } of [stands, note]) equal(words.getAttribute('aria-live'), 'off', 'the part itself is not live');
});

test('what is said at one time is all read', async t => {
  const { put, heard, listen } = open(t), saving = put('saving'), note = put('answer');
  listen();
  sayIn(note.words, 'Moved.');
  saving.words.textContent = 'Saving…';
  await pause(80);
  deepEqual(heard.sort(), ['Moved.', 'Saving…']);
});

test('words that somebody else writes are drawn in the short form they brought, and never cut by a rule', async t => {
  const { window, put } = open(t), page = put('stands', { fits: true });
  const real = window.getComputedStyle.bind(window);
  window.getComputedStyle = node => node.dataset.slot === 'agility-said' ? { minHeight: '20px' } : real(node);
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { get() {
    return 20 * Math.ceil((this.dataset.said ?? this.textContent).length / 30);
  } });
  const long = 'Undo starts over: the page was changed outside this tab.';
  page.words.textContent = withShort(long, 'Undo starts over.');
  await pause();
  deepEqual([page.words.dataset.said, page.words.textContent], ['Undo starts over.', long]);
  const file = 'The picture view.large.jpg was not added to the page.';
  page.words.textContent = file;
  await pause();
  deepEqual([page.words.dataset.said, page.words.textContent], [undefined, file]);
});

test('a new page takes away what belongs to the one before', async t => {
  const { editor, put } = open(t), stands = put('stands'), note = put('answer', { empty: () => sayIn(note.words, '') });
  sayIn(note.words, 'Undid: moved Heading.');
  stands.words.textContent = 'Must be fixed.';
  emptySaid(editor);
  deepEqual([note.words.textContent, stands.words.textContent], ['', 'Must be fixed.']);
});

test('what stands keeps the room seen while an answer speaks, and never more than half the window', async t => {
  const { window, document, put } = open(t), stands = put('stands'), note = put('answer', { fits: true });
  const hold = document.querySelector('[data-slot=agility-said]');
  // 600 px of standing messages in a place that shows 422 of them.
  let shown = 422;
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { get() {
    return this === hold ? shown : this.dataset.slot === 'agility-said-line' && stands.seen() ? 600 : 20;
  } });
  const real = window.getComputedStyle.bind(window);
  window.getComputedStyle = node => node === hold ? { minHeight: '20px' } : real(node);
  stands.words.textContent = 'Three things must be fixed.';
  await pause();
  sayIn(note.words, 'Moved to block 2 of 4.');
  deepEqual([stands.seen(), note.seen()], [false, true]);
  match(hold.style.minHeight, /min\(422px, 50dvh\)/);
  // What is seen of the answer is not what stood.
  shown = 80;
  sayIn(note.words, 'Moved to block 3 of 4.');
  match(hold.style.minHeight, /min\(422px, 50dvh\)/);
  sayIn(note.words, '');
  ok(stands.seen() && !hold.style.minHeight.includes('422'));
});

test('advice follows what the author used last, touch or keys, also while it stands there', async t => {
  const { window, document, editor, put, heard, listen } = open(t), note = put('answer', { fits: true });
  const field = editor.appendChild(document.createElement('bp-paper-editor'));
  // No layout here, and no room for more than the fewest words until the note is said to be low.
  let high = 20;
  Object.defineProperty(note.words, 'offsetHeight', { get: () => high });
  const use = (at, type, how) => at.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), how));
  const finger = () => use(document.body, 'pointerdown', { pointerType: 'touch' });
  /** What is drawn, and what is there for a screen reader that comes upon it. */
  const says = () => [note.words.dataset.said ?? note.words.textContent, note.words.textContent];
  listen();
  const KEYS = 'Esc or Ctrl+Enter saves.', TAP = 'Tap outside to save.';
  const advice = { keys: true, short: 'Esc saves.', touch: TAP };
  sayIn(note.words, KEYS, advice);
  deepEqual(says(), ['Esc saves.', KEYS]);
  finger();
  deepEqual(says(), [TAP, TAP], 'no keys beside the words for touch');
  use(document.body, 'mousedown', {});
  // A keyboard on the screen: letters, Enter and the arrows of its own in a text, and what it still composes.
  for (const key of ['a', 'Enter', 'Backspace', 'ArrowLeft']) use(field, 'keydown', { key });
  for (const how of [{ key: 'Unidentified' }, { key: 'Process' }, { key: 'a', isComposing: true },
    { key: 'Enter', keyCode: 229 }]) for (const at of [field, document.body]) use(at, 'keydown', how);
  equal(byTouch(document), true);
  // A real one: a key outside a text, or one that no keyboard on the screen has.
  for (const [at, how] of [[document.body, { key: 'ArrowDown' }], [field, { key: 'Escape' }], [field, { key: 'Tab' }],
    [field, { key: 'b', ctrlKey: true }]]) {
    finger();
    use(at, 'keydown', how);
    deepEqual([byTouch(document), ...says()], [false, 'Esc saves.', KEYS], how.key);
  }
  high = 1;
  finger();
  use(document.body, 'pointerdown', { pointerType: 'mouse' });
  deepEqual([byTouch(document), ...says()], [false, KEYS, KEYS], 'with room, all of it');
  await pause(80);
  deepEqual(heard, [KEYS], 'a change of hands is not read out');
  finger();
  sayIn(note.words, KEYS, advice);
  await pause(80);
  deepEqual([heard.slice(1), ...says()], [[TAP], TAP, TAP], 'nor are keys, by touch');
  stopSaid(editor);
  use(document.body, 'keydown', { key: 'Escape' });
  equal(byTouch(document), true, 'taken down, it follows nothing');
});
