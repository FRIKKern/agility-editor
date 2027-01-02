// Words that are marked over several texts with the mouse: Backspace, a letter, Enter, a cut and a paste do to them what
// they do in any text editor, in one step. Where something would go that wasn't marked, nothing is changed, and the
// author is told why. How a browser sends `cut` and `paste` then is tried in Chrome (judge/browser).
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { asked, h, p, page, quiet, view } from '../test-support/across-page.mjs';
import { later } from '../test-support/slow-app.mjs';

const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
const A = 'First line here.', B = 'Second line here.', C = 'Third line here.', D = 'Fourth line here.';
const all = () => [p('a', A), p('b', B), p('c', C), p('d', D)];
const picture = { id: 'img', type: 'figure', src: 'https://example.org/a.png', alt: 'A pier' };
const RUNS = [{ type: 'text', value: 'A ' }, { type: 'text', value: 'bold', marks: ['strong'] }];
/** Words in italics, as the editor stores them. */
const SLANTED = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'A ', marks: [] },
  { type: 'text', text: 'slanted', marks: [{ type: 'italic' }] }] }] };
/** @typedef {Record<string, any>} Any */

/** From letter `n` of text `from` to letter `m` of `to`. @param {any} me @param {string} from @param {number} n
 * @param {string} to @param {number} m */
async function mark(me, from, n, to, m) {
  if (me.box().localName === 'textarea') await me.press('Escape');
  await me.open(from);
  await me.drag(n, to, m);
  ok(me.marked().length, 'it is marked');
}
/** Nothing is changed, the marking stands, no step is made, and it is said why. @param {any} me @param {RegExp} why
 * @param {() => Promise<unknown>} act */
async function stays(me, why, act) {
  const before = me.editor.section, marked = me.marked(), { value } = me.box(), steps = [];
  const hear = (/** @type {any} */ ev) => steps.push(ev.detail);
  me.editor.addEventListener('bp-agility:ops', hear);
  await act();
  me.editor.removeEventListener('bp-agility:ops', hear);
  deepEqual([me.editor.section, me.marked(), me.box().value, steps], [before, marked, value, []]);
  match(me.note(), why);
}

/** What is done, the texts then, and the caret: in which text, and before which letter.
 * @type {[string, (me: any) => Promise<unknown>, string[], number, number][]} */
const ACTS = [
  ['Backspace', (me) => me.press('Backspace'), ['First line here.'], 0, 6],
  ['Delete', (me) => me.press('Delete'), ['First line here.'], 0, 6],
  ['a letter', (me) => me.press('x'), ['First xline here.'], 0, 7],
  ['Enter', (me) => me.press('Enter'), ['First', 'line here.'], 1, 0],
  ['Shift and Enter', (me) => me.press('Enter', { shiftKey: true }), ['First \nline here.'], 0, 7],
  ['a paste of one line', (me) => me.clip('paste', 'one '), ['First one line here.'], 0, 10],
  ['a paste of three', (me) => me.clip('paste', 'one\r\n\r\ntwo\nthree\n'), ['First one', 'two', 'threeline here.'],
    2, 5],
  ['a cut', (me) => me.clip('cut'), ['First line here.'], 0, 6],
];
for (const [name, act, now, text, at] of ACTS) for (const up of [true, false]) {
  test(`${name}, marked ${up ? 'up' : 'down'}: one step, one Undo and one Redo`, async (t) => {
    const me = await page(t, all()), before = me.editor.section;
    await (up ? mark(me, 'c', 6, 'a', 6) : mark(me, 'a', 6, 'c', 6));
    deepEqual(me.marked(), [['a', 'line here.'], ['b', B], ['c', 'Third ']]);
    await act(me);
    const done = me.editor.section, caret = [now[text], at, at];
    for (let round = 0; round < 2; round++) {
      deepEqual([me.texts(), me.caret().slice(1)], [[...now, D], caret]);
      deepEqual([me.editor.section, me.marked()], [done, []]);
      deepEqual(Object.values(done.layout.frames.wide.places).map(({ area }) => area[0]).sort(),
        me.texts().map((/** @type {string} */ _, /** @type {number} */ i) => i + 1), 'each has a row of its own');
      await me.press('z', UNDO);
      deepEqual(me.editor.section, before);
      deepEqual(me.caret(), up ? ['c', C, 6, 6] : ['a', A, 6, 6], 'where the button went down');
      await me.press('z', REDO);
    }
    equal(me.editor.undo(), true);
    equal(me.editor.undo(), false, 'it was one step');
    await me.settle();
    deepEqual(me.stored(), me.editor.section);
  });
}

test('a cut gives the clipboard what a copy does, and where that takes nothing, nothing goes', async (t) => {
  const me = await page(t, all());
  await mark(me, 'c', 6, 'a', 6);
  const copied = await me.clip('copy');
  await stays(me, /^Nothing was changed: the words couldn’t be copied\.$/, () => me.clip('cut', '', true));
  equal(await me.clip('cut'), copied);
  equal(copied, `line here.\n${B}\nThird `);
  deepEqual(me.texts(), [A, D]);
});

test('the keys for cut and paste leave it to the browser, which sends them', async (t) => {
  const me = await page(t, all());
  await mark(me, 'c', 6, 'a', 6);
  for (const [key, how] of /** @type {[string, object][]} */ ([['x', { metaKey: true }], ['v', { ctrlKey: true }],
    ['Insert', { shiftKey: true }]])) {
    const marked = me.marked();
    let takes = false;
    me.box().addEventListener('keydown', (/** @type {any} */ { target }) => { takes = !target.readOnly; }, { once: true });
    const ev = await me.press(key, how);
    deepEqual([ev.defaultPrevented, takes, me.marked()], [false, true, marked], key);
    await later();
    equal(me.box().readOnly, true, 'and then it takes no letter again');
  }
  deepEqual(me.texts(), [A, B, C, D]);
});

test('the letters after the first go on behind it, and the first is not lost', async (t) => {
  const me = await page(t, all());
  await mark(me, 'a', 6, 'c', 6);
  for (const letter of 'My own ') await me.press(letter);
  deepEqual(me.caret(), ['a', 'First My own line here.', 13, 13]);
  await me.press('Escape');
  deepEqual(me.texts(), ['First My own line here.', D]);
});

test('the first one’s kind is what is left, with what else it has', async (t) => {
  const quote = { id: 'q', type: 'quote', text: B, attribution: 'The keeper' };
  for (const [first, last, key, now] of /** @type {[Any, Any, string, Any[]][]} */ ([
    [h('a', A, { anchor: 'here' }), p('c', C), 'Backspace', [h('a', A, { anchor: 'here' })]],
    [p('a', A, { align: 'center' }), h('c', C), 'Backspace', [p('a', A, { align: 'center' })]],
    [{ ...quote, text: A }, p('c', C), 'Backspace', [{ ...quote, text: A }]],
    [h('a', A), p('c', 'Third\nline\nhere.'), 'x', [h('a', 'First x line here.')]],
  ])) {
    const me = await page(t, [first, p('b', B), last, p('d', D)]), at = 6 - Number(key === 'x');
    await mark(me, 'c', at, first.id, 6);
    await me.press(key);
    deepEqual(me.editor.section.blocks.slice(0, -1), now);
  }
  // Enter in a heading goes on in a paragraph.
  const me = await page(t, [h('a', A), p('b', B), h('c', C)]);
  await mark(me, 'a', 6, 'c', 6);
  await me.press('Enter');
  deepEqual([me.types(), me.texts()], [['heading', 'paragraph'], ['First', 'line here.']]);
});

test('Backspace after Enter gives the same words, with the space they were parted at', async (t) => {
  const me = await page(t, all());
  await mark(me, 'c', 6, 'a', 6);
  await me.press('Enter');
  await me.press('Backspace');
  deepEqual([me.texts(), me.caret().slice(1)], [[A, D], [A, 6, 6]]);
});

test('texts with italics or links, lists and quotes go when all of them is marked', async (t) => {
  const between = [{ id: 'r', type: 'paragraph', text: SLANTED }, { id: 'l', type: 'list', items: ['One', 'Two'] },
    { id: 'q', type: 'quote', text: 'Said.' }, h('h', 'Next', { anchor: 'next' }), p('e', '')];
  const me = await page(t, [p('a', A), ...between, p('d', D)]), before = me.editor.section;
  await mark(me, 'a', 6, 'd', 7);
  await me.press('Backspace');
  deepEqual(me.texts(), ['First line here.']);
  await me.press('z', UNDO);
  deepEqual(me.editor.section, before);
});

test('an end with italics or links is marked whole, and nothing that is left loses them', async (t) => {
  const rich = { id: 'r', type: 'paragraph', text: SLANTED }, beside = { ...rich, id: 's' };
  const first = await page(t, [beside, rich, p('b', B), p('c', C)]);
  await mark(first, 'c', 6, 'r', 3);
  deepEqual(first.marked()[0], ['r', 'A slanted'], 'all of it');
  await first.press('x');
  deepEqual([first.types(), first.editor.section.blocks[0]], [['paragraph', 'paragraph'], beside]);
  const now = first.editor.section.blocks[1];
  deepEqual([now.id, now.text, JSON.stringify(now).includes('slanted')], ['r', 'xline here.', false]);
  await first.press('z', UNDO);
  deepEqual(first.editor.section.blocks[1], rich);

  const last = await page(t, [p('a', A), p('b', B), rich, beside]);
  await mark(last, 'a', 6, 'r', 3);
  await last.press('Backspace');
  deepEqual(last.editor.section.blocks, [p('a', 'First '), beside]);
  deepEqual(last.caret(), ['a', 'First ', 6, 6], 'the next word has its space');

  // Marks the page draws as plain words: then a part of them can be marked, and the rest would lose them.
  const old = await page(t, [p('a', A), p('b', B), { id: 'o', type: 'paragraph', content: RUNS }]);
  await mark(old, 'a', 6, 'o', 3);
  await stays(old, /has formatting or links/, () => old.press('Backspace'));
});

test('a list that it begins in goes, and the rest stands in its own block', async (t) => {
  const me = await page(t, [p('a', A), { id: 'l', type: 'list', items: ['One', 'Two'] }, p('b', B), h('c', C)]);
  await mark(me, 'c', 6, 'l', 1);
  await me.press('x');
  deepEqual(me.editor.section.blocks, [p('a', A), h('c', 'xline here.')]);
  deepEqual(me.caret(), ['c', 'xline here.', 1, 1]);
});

/** Words with a picture among them, which the page doesn’t draw. */
const PICTURED = [{ type: 'text', text: 'Seen ' }, { type: 'image', src: 'https://example.org/b.png' },
  { type: 'text', text: 'here' }];
/** The points of a list with `levels` lists below it, one in another. @param {number} levels @returns {Any[]} */
const deep = (levels) => [{ text: `Level ${levels}`, checked: true,
  ...(levels && { children: [{ type: 'list', items: deep(levels - 1) }] }) }];

test('a list goes with its ticks and all the lists in it that are drawn, and one Undo brings it back', async (t) => {
  const list = { id: 'l', type: 'list', task: true, items: [...deep(6), { id: 'i', content: RUNS }, 'Socks'] };
  const me = await page(t, [p('a', A), list, p('c', C)]), before = me.editor.section;
  await mark(me, 'a', 6, 'c', 6);
  await me.press('Backspace');
  deepEqual(me.texts(), ['First line here.']);
  await me.press('z', UNDO);
  deepEqual(me.editor.section, before);
});

test('what the first or the last text has among its words doesn’t go unseen', async (t) => {
  const noted = structuredClone(SLANTED);
  Object.assign(noted.blocks[0].content[1], { note: 'blue' });
  for (const [text, why] of /** @type {[Any, RegExp][]} */ ([[{ text: noted }, /more than its words/],
    [{ content: PICTURED }, /Nothing was changed: /]])) {
    const rich = { id: 'r', type: 'paragraph', ...text };
    const first = await page(t, [rich, p('b', B), p('c', C)]);
    await mark(first, 'c', 6, 'r', 0);
    await stays(first, why, () => first.press('Backspace'));
    const last = await page(t, [p('a', A), p('b', B), rich]);
    await mark(last, 'a', 6, 'r', 8);
    await stays(last, why, () => last.press('Backspace'));
  }
});

/** What stands between two paragraphs, and what is said of it. @type {[string, Any, RegExp][]} */
const SHUT = [
  ['a picture', picture, /there is a picture in what is selected/],
  ['a picture with a caption', { ...picture, caption: 'The pier' }, /there is a picture in what is selected/],
  ['a button', { id: 'go', type: 'action', label: 'Go', href: '#' }, /there is a button in what is selected/],
  ['a divider', { id: 'hr', type: 'divider' }, /not everything that is selected is a text/],
  ['a text from a field', p('f', 'Filled', { binding: { field: 'summary' } }), /filled from a field/],
  ['a quote with a name', { id: 'q', type: 'quote', text: 'Said.', attribution: 'The keeper' }, /more than its words/],
  ['words that hide others', p('o', 'Seen', { content: RUNS }), /words or formatting that the page doesn’t show/],
  ['the title', h('t', 'The title', { level: 1 }), /the page would lose its title/],
  ['a list that shows only its heading', { id: 'l', type: 'list', heading: 'Bring', items: ['Towel', 'Socks'] },
    /words or formatting that the page doesn’t show/],
  ['a list with a text that isn’t drawn', { id: 'l', type: 'list', text: 'Bring', items: ['Towel', 'Socks'] },
    /words or formatting that the page doesn’t show/],
  ['a list with a note in one of its points', { id: 'l', type: 'list', items: [{ text: 'Towel', note: 'blue' },
    'Socks'] }, /more than its words/],
  ['a list that goes deeper than is drawn', { id: 'l', type: 'list', items: deep(7) },
    /words or formatting that the page doesn’t show/],
  ['a text with a picture among its words', { id: 'o', type: 'paragraph', content: PICTURED }, /more than its words/],
  ['a list with a picture among the words of a point', { id: 'l', type: 'list', items: [{ content: PICTURED }] },
    /more than its words/],
];
for (const [name, block, why] of SHUT) {
  test(`over ${name} nothing is changed, whatever the key, and it is said`, async (t) => {
    const me = await page(t, [p('a', A), block, p('c', C)]);
    await mark(me, 'c', 6, 'a', 6);
    for (const act of [() => me.press('Backspace'), () => me.press('Delete'), () => me.press('Enter'),
      () => me.clip('cut')]) await stays(me, new RegExp(`^Nothing was changed: .*${why.source}`), act);
    for (const [act, words] of /** @type {[() => Promise<unknown>, string][]} */ ([[() => me.press('x'), 'x'],
      [() => me.clip('paste', 'one\ntwo'), 'one two']])) {
      await stays(me, new RegExp(`^Not written: “${words}”\\. Nothing was changed: .*${why.source}`), act);
    }
    await me.press('Escape');
    deepEqual(me.caret(), ['c', C, 6, 6]);
  });
}

test('from a caption or a button’s words nothing is changed', async (t) => {
  for (const [block, why] of /** @type {[Any, RegExp][]} */ ([[{ ...picture, caption: 'The pier' }, /a picture/],
    [{ id: 'go', type: 'action', label: 'Go on here', href: '#' }, /a button/]])) {
    const me = await page(t, [p('a', A), p('b', B), block]);
    await mark(me, block.id, 2, 'a', 6);
    await stays(me, why, () => me.press('Backspace'));
  }
});

test('what the last text has beside its words doesn’t go unseen, nor a text a layout rule uses', async (t) => {
  const me = await page(t, [p('a', A), p('b', B), h('c', C, { anchor: 'here' })]);
  await mark(me, 'a', 6, 'c', 6);
  await stays(me, /more than its words/, () => me.press('Backspace'));
  const rule = await page(t, all(), ({ layout }) => { layout.relations = [{ rel: 'lead', block: 'b' }]; });
  await mark(rule, 'a', 6, 'c', 6);
  await stays(rule, /used by a layout rule/, () => rule.press('Backspace'));
});

test('texts that don’t make one column stay', async (t) => {
  const me = await page(t, all(), ({ layout }) => {
    Object.assign(layout.frames.wide.places, { b: { area: [2, 5, 3, 12] }, c: { area: [2, 13, 3, 21] },
      d: { area: [3, 5, 4, 21] } });
  });
  await mark(me, 'a', 6, 'd', 7);
  await stays(me, /don’t stand in one column/, () => me.press('Backspace'));

  // One under another, but with a picture beside the middle one.
  const beside = await page(t, [p('a', A), p('b', B), picture, p('c', C)], ({ layout }) => {
    layout.frames.wide.places = { a: { area: [1, 5, 2, 21] }, b: { area: [2, 5, 3, 12] },
      img: { area: [2, 13, 3, 21] }, c: { area: [3, 5, 4, 21] } };
  });
  await mark(beside, 'a', 6, 'c', 6);
  await stays(beside, /don’t stand in one column/, () => beside.press('Backspace'));
});

test('all of it: the next letter begins a new paragraph in its place', async (t) => {
  const me = await page(t, all()), before = me.editor.section;
  await mark(me, 'b', 0, 'c', C.length);
  await me.press('Backspace');
  deepEqual([me.texts(), me.caret()], [[A, D], ['a', '', 0, 0]]);
  for (const letter of 'New') await me.press(letter);
  await me.press('Escape');
  deepEqual(me.texts(), [A, 'New', D]);
  await me.press('z', UNDO);
  await me.press('z', UNDO);
  deepEqual(me.editor.section, before);

  // With no text above, the paragraph is there, without words.
  for (const [blocks, to, rest] of /** @type {[Any[], string, string[]][]} */ ([
    [[h('b', B), p('c', C), p('d', D)], 'c', [D]], [all(), 'd', []]])) {
    const first = await page(t, blocks), was = first.editor.section, [{ id }] = blocks;
    await mark(first, id, 0, to, 20);
    await first.press('Backspace');
    deepEqual([first.texts(), first.types()[0], first.caret().slice(1)], [['', ...rest], 'paragraph', ['', 0, 0]]);
    await first.press('z', UNDO);
    deepEqual(first.editor.section, was);
    await first.press('Escape');
    await mark(first, id, 0, to, 20);
    await first.press('x');
    deepEqual([first.texts(), first.types()[0]], [['x', ...rest], blocks[0].type], 'a letter keeps the kind');
  }

  const title = await page(t, [h('t', 'Title', { level: 1 }), p('c', C)]);
  await mark(title, 't', 0, 'c', C.length);
  await title.press('Delete');
  deepEqual([title.editor.section.blocks, title.caret()], [[h('t', '', { level: 1 })], ['t', '', 0, 0]]);
});

test('Enter with nothing left on one side', async (t) => {
  const me = await page(t, all());
  await mark(me, 'a', 6, 'c', C.length);
  await me.press('Enter');
  deepEqual([me.texts(), me.caret()], [['First', D], ['a', '', 0, 0]]);
  for (const letter of 'New') await me.press(letter);
  await me.press('Escape');
  deepEqual(me.texts(), ['First', 'New', D]);
  const over = await page(t, all());
  await mark(over, 'c', 6, 'a', 0);
  await over.press('Enter');
  deepEqual([over.texts(), over.caret()], [['line here.', D], ['a', 'line here.', 0, 0]]);
  const heading = await page(t, [h('a', A), p('c', 'Third\nline\nhere.'), p('d', D)]);
  await mark(heading, 'c', 6, 'a', 0);
  await heading.press('Enter');
  deepEqual(heading.editor.section.blocks[0], h('a', 'line here.'), 'in a heading a line break is a space');
});

test('words written before the drag are a step of their own, which Undo leaves', async (t) => {
  const me = await page(t, all()), before = me.editor.section;
  await me.open('c');
  me.box().setSelectionRange(0, 0);
  for (const letter of 'My ') await me.press(letter);
  await me.drag(9, 'a', 6);
  await me.press('Backspace');
  deepEqual(me.texts(), [A, D]);
  await me.press('z', UNDO);
  deepEqual([me.texts(), me.caret()], [[A, B, `My ${C}`, D], ['c', `My ${C}`, 9, 9]]);
  await me.press('z', UNDO);
  deepEqual(me.editor.section, before);
});

test('from a new paragraph with no block yet, which gets one in a step of its own', async (t) => {
  const me = await page(t, all());
  await me.open('b');
  me.box().setSelectionRange(B.length, B.length);
  await me.press('Enter');
  for (const letter of 'New one') await me.press(letter);
  await me.drag(4, 'a', 6);
  await me.press('Backspace');
  deepEqual([me.texts(), me.caret()], [['First one', C, D], ['a', 'First one', 6, 6]]);
  await me.press('z', UNDO);
  deepEqual([me.texts(), me.caret().slice(1)], [[A, B, 'New one', C, D], ['New one', 4, 4]]);
});

const WAITS = /** @type {[string, (me: any) => Promise<unknown>, string, string[], string][]} */ ([
  ['Backspace', (me) => me.press('Backspace'), 'First YZline here.', [A], ''],
  ['a letter', (me) => me.press('x'), 'First xYZline here.', ['First xline here.'], 'x'],
  ['Enter', (me) => me.press('Enter'), 'First \nYZline here.', ['First', 'line here.'], ''],
  ['a paste of two', (me) => me.clip('paste', 'one\ntwo'), 'First one\ntwoYZline here.',
    ['First one', 'twoline here.'], 'one two'],
]);
for (const [name, act, shown, now, letters] of WAITS) for (const up of [true, false]) {
  test(`${name}, marked ${up ? 'up' : 'down'}, in an app that takes its time, and says yes or no`, async (t) => {
    for (const more of ['YZ', '']) {
      const me = await asked(t, all());
      await (up ? mark(me, 'c', 6, 'a', 6) : mark(me, 'a', 6, 'c', 6));
      await act(me);
      equal(me.waiting(), 1);
      for (const letter of more) await me.press(letter);
      deepEqual([me.box().value, me.texts()], [shown.replace('YZ', more), [A, B, C, D]]);
      const [was] = me.caret();
      me.fail('no');
      await me.answer();
      me.fail('');
      const own = up ? C : A;
      deepEqual([me.texts(), me.boxes(), me.caret()], [[A, B, C, D], [own], [was, own, 6, 6]], 'as it was');
      const lost = letters + more;
      match(me.note(), new RegExp(`^${lost && `Not written: “${lost}”\\. `}Nothing was changed: the editor refused`));
      equal(/not saved/i.test(me.said()), false);

      await me.press('Escape');
      await (up ? mark(me, 'c', 6, 'a', 6) : mark(me, 'a', 6, 'c', 6));
      await act(me);
      for (const letter of more) await me.press(letter);
      await me.answer();
      deepEqual([me.texts(), me.caret()[1]], [[...now, D], shown.replace('YZ', more).split('\n').at(-1)]);
      await me.press('Escape');
      await me.all();
      deepEqual(me.texts(), [...shown.replace('YZ', more).split('\n').map((words) => words.trim()), D]);
    }
  });
}

test('after a no, whoever heard the letters hears that they are gone, and nobody else hears anything', async (t) => {
  for (const [keys, hears] of /** @type {[string[], boolean][]} */ ([[['x', 'Y', 'Z'], true],
    [['Backspace', 'Y', 'Backspace'], true], [['x'], false], [['Backspace'], false]])) {
    const me = await asked(t, all()), heard = /** @type {string[]} */ ([]);
    await mark(me, 'a', 6, 'c', 6);
    me.editor.addEventListener('input', () => { heard.push(me.box().value); });
    for (const key of keys) await me.press(key);
    equal(heard.length, keys.length - 1, 'the key that changes the marking is no letter in the text');
    me.fail('no');
    await me.answer();
    me.fail('');
    deepEqual([me.box().value, heard.slice(keys.length - 1)], [A, hears ? [A] : []], keys.join(' '));
  }
});

test('on a locked page, or while an app has another step, nothing is changed, and the letter is named', async (t) => {
  const me = await asked(t, all());
  await mark(me, 'c', 6, 'a', 6);
  me.editor.readOnly = true;
  await stays(me, /^Not written: “x”\. Nothing was changed: the editor is read-only\.$/, () => me.press('x'));
  await stays(me, /^Nothing was changed: the editor is read-only\.$/, () => me.press('Backspace'));
  me.editor.readOnly = false;
  me.editor.apply({ op: 'patch-block', id: 'd', set: { text: 'Else' } }, 'Else');
  await stays(me, /^Not written: “x”\. Nothing was changed: a save is still in progress\.$/, () => me.press('x'));
  await me.all();
  await me.press('Backspace');
  await me.all();
  deepEqual(me.texts(), [A, 'Else']);
});

test('what somebody else has changed since it was marked doesn’t go before the author has seen it', async (t) => {
  /** @type {[any, string[]][]} */ const steps = [
    [{ op: 'patch-block', id: 'b', set: { text: 'Theirs.' } }, [A, D]],
    [{ op: 'patch-block', id: 'a', set: { text: `Very ${A}` } }, [`Very ${A}`, D]],
    [{ op: 'patch-block', id: 'c', set: { text: `The ${C}` } }, [A, D]],
    [{ op: 'remove-block', id: 'b' }, [A, D]],
    [[{ op: 'insert-after', afterId: 'b', block: p('n', 'Theirs.') }, ...['d', 'c', 'n'].map((id, i) =>
      ({ op: 'place', frame: 'wide', id, area: [5 - i, 5, 6 - i, 21] }))], [A, D]],
  ];
  for (const [step, now] of steps) for (const key of ['Backspace', 'x']) {
    const me = await page(t, all());
    await mark(me, 'c', 6, 'a', 6);
    ok(me.editor.apply(step));
    await quiet();
    const theirs = me.editor.section;
    await stays(me, /Nothing was changed: somebody else has changed what is selected/, () => me.press(key));
    await me.press(key);
    deepEqual(me.texts(), key === 'x' ? now.with(0, now[0].replace('line', 'xline')) : now, JSON.stringify(step));
    await me.press('z', UNDO);
    deepEqual(me.editor.section, theirs, 'their step stands');
  }
  // A key that does nothing for another reason hasn't told of it.
  const me = await page(t, all());
  await mark(me, 'c', 6, 'a', 6);
  ok(me.editor.apply(steps[0][0]));
  await quiet();
  me.editor.readOnly = true;
  await stays(me, /the editor is read-only/, () => me.press('Backspace'));
  me.editor.readOnly = false;
  await stays(me, /somebody else has changed what is selected/, () => me.press('Backspace'));
});

test('over another text that is open with refused words nothing is changed', async (t) => {
  const me = await asked(t, all());
  await me.open('b');
  me.fail('no');
  await me.press('!');
  await me.press('Escape');
  await me.answer();
  await me.open('d');
  await me.answer();
  await later(60);
  if (me.box().localName !== 'textarea') await me.press('Enter');
  me.fail('');
  await me.drag(7, 'a', 6);
  await stays(me, /words that aren’t saved yet/, () => me.press('Backspace'));
  equal(me.boxes().includes(`${B}!`), true);
});

// Every letter on the page is another, so each can be followed.
const SEEDS = Number(process.env.SEEDS ?? 40), FROM = Number(process.env.FROM ?? 1);
/** The same numbers for the same seed. @param {number} seed */
function dice(seed) {
  let x = seed * 7919 + 13;
  return (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
}
const letter = (/** @type {number} */ n) => String.fromCharCode(0x4e00 + n);
const lettersIn = (/** @type {string} */ words) => new Set(words.match(/[\u4e00-\u9fff]/g) ?? []);
/** How many times marked words were changed, in all the runs. */ let changes = 0;

/** @param {any} t @param {number} seed @param {boolean} waits */
async function anyOrder(t, seed, waits) {
  let next = 0;
  const some = (/** @type {number} */ n) => Array.from({ length: n }, () => letter(next++)).join('');
  const blocks = ['a', 'b', 'c', 'd', 'e'].map((id, i) => i === 2 ? h(id, some(6)) : p(id, some(6)));
  blocks.splice(1 + seed % 4, 0, seed % 3 ? p('r', some(5)) : { ...picture, caption: some(4) });
  const me = await (waits ? asked : page)(t, blocks), random = dice(seed), { editor, canvas } = me;
  const boxes = () => [...canvas.querySelectorAll('textarea')];
  /** What can go now: it was marked as a key came, or an Undo or Redo takes its step. Once an app has answered, what
   * is still there can't go later. @type {Set<string>} */ const may = new Set();
  /** What can go at any time: letters taken out of an open text one by one, which are on the page until it is left, and
   * somebody else's in a text that is open, which the author is asked about. @type {Set<string>} */ const own = new Set();
  /** @type {Set<string>} */ const brought = new Set(), gone = new Set();
  /** @type {string[]} */ const done = [];
  let told = '';
  const put = (/** @type {Set<string>} */ to, /** @type {Iterable<string>} */ letters) => {
    for (const each of letters) to.add(each);
  };
  const where = () => `seed ${seed}: ${done.join(', ')} ⇒ ${me.texts().join(' ¶ ')} and open ${
    boxes().map(({ value }) => value).join(' ¶ ')}`;
  const look = (/** @type {string} */ what) => {
    told += [...view.document.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ');
    const there = lettersIn([...me.texts(), ...boxes().map(({ value }) => value)].join(' ')), said = lettersIn(told);
    for (let n = 0; n < next; n++) {
      const each = letter(n);
      ok(there.has(each) || may.has(each) || own.has(each) || said.has(each), `${each} went with ${what}, ${where()}`);
      if (!there.has(each)) gone.add(each); else if (!me.waiting()) may.delete(each);
    }
    const stored = me.texts().join('').match(/[\u4e00-\u9fff]/g) ?? [];
    equal(new Set(stored).size, stored.length, `a letter is there twice, ${where()}`);
  };
  /** A key or a paste in the open text. @param {() => Promise<unknown>} act */
  const key = async (act) => {
    const marked = me.marked().map((/** @type {string[]} */ [, words]) => words).join(''), box = me.box();
    const was = [me.texts().join(), box.value];
    put(may, lettersIn(marked));
    await act();
    if (!marked) {
      const now = lettersIn(box.value);
      if (box === me.box()) put(own, [...lettersIn(was[1])].filter((each) => !now.has(each)));
    } else if (me.waiting() || me.texts().join() !== was[0] || me.box().value !== was[1]) changes++;
    else match(me.note(), /Nothing was changed|Not written/, where());
  };
  const bring = (/** @type {number} */ n) => {
    const words = some(n);
    put(brought, words);
    return words;
  };
  for (let i = 0; i < 24; i++) {
    const at = random(16), ids = editor.section.blocks.map((/** @type {any} */ { id }) => id);
    const id = ids[random(ids.length)], to = ids[random(ids.length)];
    if (at < 6) {
      if (me.box().localName === 'textarea') await me.press('Escape');
      if (waits) await me.all(1);
      await me.open(id);
      const box = me.box();
      if (box.localName === 'textarea' && box.value && id !== to) {
        await me.drag(random(box.value.length + 1), to, random(7));
      }
      done.push(`${id} to ${to}`);
    }
    if (at < 11) {
      if (me.box().localName !== 'textarea') continue;
      const what = ['Backspace', 'Delete', 'Enter', 'letter', 'paste', 'lines', 'cut'][random(7)];
      done.push(what);
      if (what === 'letter') await key(() => me.press(bring(1)));
      else if (what === 'cut') await key(() => me.clip('cut'));
      else if (what === 'paste') await key(() => me.clip('paste', bring(3)));
      else if (what === 'lines') await key(() => me.clip('paste', [...bring(2)].join('\n')));
      else await key(() => me.press(what));
    } else if (at < 13) {
      const undo = at === 11;
      done.push(undo ? 'Undo' : 'Redo');
      // An Undo takes away what was brought, and a Redo what has gone before.
      put(may, undo ? brought : gone);
      await me.press('z', undo ? UNDO : REDO);
    } else if (at === 13) {
      const block = editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
      if (block.type !== 'paragraph') continue;
      const more = bring(2), open = canvas.querySelector(`[data-block-id="${id}"] textarea`);
      done.push(`theirs in ${id}`);
      const took = editor.apply({ op: 'patch-block', id, set: { text: `${block.text}${more}` } });
      // An app can say no to them, and so can the author.
      if (!took || waits || open) put(own, more);
      await quiet();
    } else if (waits) {
      done.push(at === 14 ? 'yes' : 'no');
      me.fail(at === 14 ? '' : 'no');
      await me.answer();
      me.fail('');
    }
    look(done[done.length - 1] ?? 'nothing');
  }
  if (waits) await me.all(1); else await me.settle();
  look('the end');
}
for (const waits of [false, true]) for (let seed = FROM; seed < FROM + SEEDS; seed++) {
  test(`${waits ? 'in an app that takes its time' : 'on its own page'} no letter goes unseen: seed ${seed}`,
    (t) => anyOrder(t, seed, waits));
}
test('and the runs did change what was marked', () => { ok(changes > SEEDS * 2, `only ${changes} times`); });
