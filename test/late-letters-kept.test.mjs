// An app takes its time to answer a step (`accept`), and the author writes on (late-letters.test.mjs). Three moments
// where the next letters had no text: a composed letter is given up as the yes comes, an emptied paragraph is taken
// away below a picture or a button, and the app sets another layout.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { later, slow, view } from '../test-support/slow-app.mjs';

const doc = view.document, KEYS = /** @type {const} */ (['Enter', 'Escape']);
/** What an eye meets in the bar. @param {any} editor */
const seen = (editor) => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
  .filter((/** @type {HTMLElement} */ each) => !each.closest('[hidden]'))
  .map((/** @type {HTMLElement} */ each) => each.textContent.trim()).filter(Boolean).join(' | ');

/** p1 is finished with `key`, and a letter is begun before the yes. @param {any} t @param {string} key */
async function begins(t, key) {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key(key);
  const box = me.box(), at = box.selectionStart, before = box.value;
  me.event('compositionstart');
  box.setRangeText('´', at, at, 'end');
  me.event('input');
  await me.answer();
  ok(box.isConnected && me.box() === box, 'the page waits for the letter');
  /** The author gives the letter up. */
  const givesUp = () => {
    box.value = before;
    box.setSelectionRange(at, at);
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  };
  return { ...me, givesUp };
}

for (const key of KEYS) {
  test(`${key}: a composed letter is given up as the app says yes: the next letters are in the text`, async (t) => {
    const me = await begins(t, key);
    me.givesUp();
    await later();
    await me.type('ny');
    deepEqual(me.caret(), key === 'Enter' ? ['p1', 'ny', 2, 2] : ['p1', 'Another paragraph!ny', 20, 20]);
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [key === 'Enter' ? ['Draft', 'Another paragraph!', 'ny']
      : ['Draft', 'Another paragraph!ny'], []]);
    doesNotMatch(me.said(), /not written/i);
  });

  test(`${key}: a letter is given up because the author leaves: no text opens again`, async (t) => {
    const me = await begins(t, key), field = doc.createElement('input');
    doc.body.append(field);
    me.givesUp();
    field.focus();
    await later();
    await me.all();
    ok(doc.activeElement === field);
    deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!'], []]);
    doesNotMatch(me.said(), /not written/i);
  });

  test(`${key}: a letter is given up because another page comes: nothing opens in it, or is said`, async (t) => {
    const me = await begins(t, key);
    me.box().addEventListener('blur', me.givesUp, { once: true });
    me.editor.section = { ...me.editor.section, blocks: [{ id: 'h1', type: 'paragraph', text: 'Other' },
      { id: 'p1', type: 'paragraph', text: 'Page' }] };
    await later();
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Other', 'Page'], []]);
    doesNotMatch(me.said(), /not written/i);
  });
}

const HUNG = { id: 'p1', type: 'paragraph', text: 'Hung' }, BELOW = { id: 'p2', type: 'paragraph', text: 'Below' };
const PICTURE = { id: 'a1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier' };

/** p2, right under `above`, is emptied and taken away with Backspace, and `up` is typed before the answer.
 * @param {any} t @param {any[]} above */
async function empties(t, above) {
  const title = { id: 'h1', type: 'heading', level: 2, heading: 'Nets' };
  const me = await slow(t, structuredClone([title, ...above, BELOW]));
  await me.open('p2');
  me.box().value = '';
  me.event('input');
  await me.key('Backspace');
  equal(me.waiting(), 1);
  for (const letter of 'up') await me.press(letter);
  await me.all();
  await later(60);
  return me;
}

for (const [what, block] of /** @type {[string, any][]} */ ([['a picture without a caption', PICTURE],
  ['a picture with a caption', { ...PICTURE, caption: 'By the pier' }],
  ['a button', { id: 'a1', type: 'action', label: 'Read more', href: '/go' }]])) {
  test(`an emptied paragraph goes below ${what}: letters typed meanwhile are named, not put there`, async (t) => {
    const me = await empties(t, [HUNG, block]);
    deepEqual(me.boxes(), []);
    deepEqual(me.editor.section.blocks.map((/** @type {any} */ at) => at.id), ['h1', 'p1', 'a1']);
    const { caption, label } = me.editor.section.blocks[2];
    deepEqual([caption, label], [block.caption, block.label], 'its own words are as they were');
    match(seen(me.editor), /Not written: “up”\. The text was no longer open\./);
    deepEqual(me.caret(), ['a1']);
    await me.key('x');
    await later(60);
    match(`${me.said()} ${seen(me.editor)}`, /“x” was not written: no text is open/);
  });
}

test('an emptied paragraph goes below another: letters typed meanwhile go on in that one', async (t) => {
  const me = await empties(t, [HUNG]);
  deepEqual(me.boxes(), ['Hungup']);
  doesNotMatch(me.said(), /not written/i);
});

for (const key of KEYS) for (const well of [true, false]) {
  test(`${key}, another layout, and ${well ? 'yes' : 'no'}: letters from before, between and after are there`,
    async (t) => {
      const me = await slow(t);
      await me.open('p1');
      await me.type('!');
      await me.key(key);
      await me.type('a');
      me.editor.frame = 'compact';
      await later();
      equal(me.canvas.dataset.frame, 'compact');
      await me.type('b');
      if (!well) me.fail('no');
      await me.answer();
      me.fail('');
      await me.type('c');
      deepEqual(me.boxes(), [key === 'Escape' ? 'Another paragraph!abc' : well ? 'abc' : 'Another paragraph!\nabc']);
      if (!well) return;
      await me.key('Escape');
      await me.all();
      deepEqual([me.texts(), me.boxes()], [key === 'Enter' ? ['Draft', 'Another paragraph!', 'abc']
        : ['Draft', 'Another paragraph!abc'], []]);
    });
}
