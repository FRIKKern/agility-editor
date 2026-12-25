// Quick clicks from text to text in an app that takes its time to answer (`accept`), a letter in each, and then on to a
// field outside the page. Each letter is stored in the text it was typed for, and the author keeps the field. A letter
// that can't be stored is told of, and that stays said.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open } from '../test-support/clicks-out.mjs';
import { later, view } from '../test-support/slow-app.mjs';

for (const [clicks, want] of /** @type {[string[], string[]][]} */ ([
  [['p1', 'h1'], ['2Draft', '1Another paragraph']],
  [['p1', 'h1', 'p1'], ['2Draft', '31Another paragraph']],
  // The 3 isn't on the page yet at the last click, so both were clicked at the same place, and stand as typed.
  [['p1', 'h1', 'p1', 'p1'], ['2Draft', '341Another paragraph']],
  [['p1', 'h1', 'p1', 'h1'], ['24Draft', '31Another paragraph']],
])) test(`${clicks.join(', ')}, then a field outside: each letter is stored, and the field keeps the focus`,
  async (t) => {
    const me = await open(t);
    for (const [i, id] of clicks.entries()) await me.click(id, String(i + 1));
    await me.out();
    await me.end();
    deepEqual(me.texts(), want, me.said());
    deepEqual(me.boxes(), [], 'no text is left open');
    doesNotMatch(me.said(), /ritten/);
  });

test('the letters stand where each click was, also twice in the same text', async (t) => {
  for (const [first, second, want] of /** @type {[number, number, string][]} */ ([[2, 4, 'DrarafXt'],
    [2, 2, 'DrarXaft'], [4, 1, 'DXrafart']])) {
    const me = await open(t);
    await me.click('p1', '!', 7);
    await me.click('h1', 'ar', first);
    await me.click('h1', 'X', second);
    await me.out();
    await me.end();
    deepEqual([me.texts(), me.boxes()], [[want, 'Another! paragraph'], []]);
  }
});

test('one Undo takes back what one click wrote', async (t) => {
  const me = await open(t), pages = [];
  for (const [id, letter] of [['p1', '1'], ['h1', '2'], ['p1', '3']]) await me.click(id, letter);
  await me.out();
  await me.end();
  for (let i = 0; i < 3; i++) { me.undo(); await me.end(); pages.push(me.texts()); }
  deepEqual(pages, [['2Draft', '1Another paragraph'], ['Draft', '1Another paragraph'],
    ['Draft', 'Another paragraph']]);
});

test('the words of a template are replaced, and a second click there goes on after the first', async (t) => {
  const me = await open(t, [{ id: 'h1', type: 'paragraph', text: 'Write a paragraph.' },
    { id: 'p1', type: 'paragraph', text: 'Another paragraph' }]);
  await me.click('p1', '!');
  await me.click('h1', 'x', 3);
  await me.click('h1', 'y', 9);
  await me.out();
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['xy', '!Another paragraph'], []]);
});

test('the app says no to the first of two in the same text: both are there, and it is sent again', async (t) => {
  const me = await open(t);
  await me.click('p1', '!');
  await me.click('h1', 'ab', 2);
  await me.click('h1', 'c', 4);
  await me.out();
  await me.answered();
  await me.answered(false);
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['Drabafct', '!Another paragraph'], []]);
});

test('the app says no to every text: each is asked for once, and all words stay, until the author acts', async (t) => {
  const me = await open(t), asked = /** @type {string[]} */ ([]), { accept } = me.editor;
  me.editor.accept = (/** @type {any} */ change) => { asked.push(JSON.stringify(change)); return accept(change); };
  await me.click('p1', '!');
  await me.click('h1', 'ab', 2);
  await me.click('h1', 'c', 4);
  await me.out();
  for (let i = 0; i < 12; i++) await me.answered(false);
  equal(me.waiting(), 0, 'nothing is asked any more');
  equal(asked.length, new Set(asked).size, 'the same words were asked for once');
  equal(asked.length, 3);
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph'], ['Drabafct', '!Another paragraph']]);
  match(me.said(), /not saved/);
  // The app is well again. The page is drawn, and still nothing is asked.
  me.editor.refreshValues();
  await later(35);
  equal(me.waiting(), 0);
  // The author goes on in one of them, and then both are stored.
  for (const id of ['h1', 'p1']) {
    me.canvas.querySelector(`[data-block-id=${id}] textarea`)?.focus();
    await me.press('Escape');
    await me.all(35);
  }
  deepEqual([me.texts(), me.boxes()], [['Drabafct', '!Another paragraph'], []]);
});

test('refused words are asked for once more when somebody else has changed the page, and then not again', async (t) => {
  const me = await open(t, ['h1', 'p1', 'p2'].map((id) => ({ id, type: 'paragraph', text: id })));
  await me.click('p1', '!');
  await me.click('h1', '?');
  await me.out();
  for (let i = 0; i < 6; i++) await me.answered(false);
  equal(me.waiting(), 0);
  me.change('p2', 'By an agent');
  await me.answered();
  let asked = 0;
  for (let i = 0; i < 12; i++) { asked += me.waiting(); await me.answered(false); }
  ok(asked >= 1 && asked <= 2, `each at most once: ${asked}`);
  equal(me.waiting(), 0);
  deepEqual([me.texts(), me.boxes()], [['h1', 'p1', 'By an agent'], ['?h1', '!p1']]);
});

test('words that wait while the app is asked are told of, beside what went wrong', async (t) => {
  const me = await open(t);
  await me.click('p1', '!');
  await me.click('h1', 'ab', 2);
  await me.click('h1', 'c', 4);
  await me.out();
  await me.answered(false);
  equal(me.note(), 'Not written: “c”. The page waits for an answer.');
  ok(me.editor.querySelector('[data-slot=agility-key-note]').hasAttribute('data-words'));
  await me.end();
  equal(me.note(), '');
});

test('somebody else changes the text before the answer: the letters go last, in order, and that is said', async (t) => {
  const me = await open(t);
  // It comes with the answer: until then the page takes no other step.
  me.editor.addEventListener('bp-agility:ops', () => me.change('h1', 'Rare'), { once: true });
  await me.click('p1', '!');
  await me.click('h1', 'ar', 2);
  await me.out();
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['Rarear', '!Another paragraph'], []]);
  match(me.note(), /^Written last in its text: “ar”\./);
});

const page = (/** @type {any} */ me, /** @type {(page: any) => void} */ change) => {
  const { section } = me.editor;
  change(section);
  me.editor.section = section;
};
// The app hadn't answered for the first letter either when the box it was sent from went with the page. Its text is in
// the page that comes.
const CLOSED = 'The text was no longer open.', LOST = `Not saved: “!”. ${CLOSED}`;
/** `why`: for the letters in h1. `whyP`: for those in p1, where it is another.
 * @type {[string, (me: any) => void, string, string[]?, string?][]} */
const CHANGES = [
  ['the page is locked', (me) => { me.editor.readOnly = true; }, 'This text can’t be edited now.'],
  ['the block is gone', (me) => page(me, (at) => { at.blocks = [at.blocks[1]]; at.layout.frames.wide.places = {}; }),
    'The text it was for is gone.', [LOST], CLOSED],
  ['the page is another', (me) => page(me, () => {}), CLOSED, [LOST]],
];
for (const [what, change, why, lost = [], whyP = why] of CHANGES)
  test(`${what} when the app answers: every letter that isn’t written is said, and stays said`, async (t) => {
  const me = await open(t);
  t.after(() => { me.editor.readOnly = false; });
  await me.click('p1', '!');
  await me.click('h1', 'ab');
  await me.click('p1', 'c');
  await me.click('h1', 'd');
  await me.out();
  change(me);
  await me.end();
  me.editor.refreshValues();
  await me.end();
  equal(me.note(), [...lost, ...[['ab', why], ['c', whyP], ['d', why]]
    .map(([letters, said]) => `Not written: “${letters}”. ${said}`)].join(' '));
});

test('a letter composed while the app decides isn’t kept, and somebody who has left is told', async (t) => {
  const me = await open(t);
  await me.click('p1', '!');
  await me.click('h1', 'a');
  await me.press('Dead');
  await me.click('p1', 'b');
  await me.out();
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['aDraft', 'b!Another paragraph'], []]);
  match(me.note(), /^A letter was not written.*Write it again\.$/);
});

test('a letter is being composed in another text: it isn’t cut short, and the others are stored', async (t) => {
  const blocks = ['h1', 'p1', 'p2'].map((id) => ({ id, type: 'paragraph', text: id }));
  const me = await open(t, blocks), { canvas } = me;
  await me.click('p2', '!');
  me.fail('no');
  await me.click('p1', 'a');
  await me.answer();
  me.fail('');
  await later(35);
  // The refused text is still open. The author goes on in the first one, clicks in it once more, and is back there.
  const kept = canvas.querySelector('[data-block-id=p2] textarea');
  equal(kept.value, '!p2');
  await me.click('h1', 'b');
  await me.click('p1', 'c');
  kept.focus();
  kept.dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  for (let i = 0; i < 8; i++) { await me.answer(); await later(35); }
  equal(view.document.activeElement === kept, true, 'the author is still composing');
  equal(kept.isConnected, true);
  kept.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  me.field.focus();
  for (let i = 0; i < 8; i++) { await me.answer(); await later(35); }
  // The page wasn't drawn while the letter was composed. The last click was before the a, in the open text.
  deepEqual([me.texts(), me.boxes()], [['bh1', 'cap1', '!p2'], []]);
  doesNotMatch(me.said(), /Written last/);
});
