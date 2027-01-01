// A drag with the mouse from the open text over others in its column marks them, and they can be copied. Until it is
// let go no key, paste or cut changes a letter anywhere, and what was written before it is kept. How it looks, what a
// real mouse does and that `copy` comes at all is tried in Chrome, on GitHub (judge/browser/select-across.test.mjs).
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { ONLY_COPIED } from '../src/element/across-keys.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const A = 'First line here.', B = 'Second line here.', C = 'Third line here.', D = 'Fourth line here.';
const p = (/** @type {string} */ id, /** @type {string} */ text, more = {}) =>
  ({ id, type: 'paragraph', text, ...more });
const all = () => [p('a', A), p('b', B), p('c', C), p('d', D)];
/** One column, each block in a row of its own. @param {any[]} blocks @returns {any} */
const column = (blocks) => ({ type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
  compactOrder: 'article', relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 24, ref: true,
    places: Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 5, i + 2, 21] }])) } } } });

/** What a browser has for it, and jsdom hasn't. @type {Map<string, any>} */
const highlights = new Map();
const win = /** @type {any} */ (view);
win.CSS = { ...globalThis.CSS, highlights };
win.scrollBy = () => {};
win.Highlight = class { constructor(/** @type {Range[]} */ ...ranges) { Object.assign(this, { ranges }); } };

/** @param {any} t @param {any} me */
function drawn(t, me) {
  const { getComputedStyle } = view, { getBoundingClientRect } = view.Element.prototype;
  t.after(() => {
    view.getComputedStyle = getComputedStyle;
    view.Element.prototype.getBoundingClientRect = getBoundingClientRect;
  });
  const canvas = me.editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const hand = mouse(view, quiet);
  const box = () => me.box().localName === 'textarea' ? me.box() : canvas.querySelector('textarea');
  const to = (/** @type {string} */ id, /** @type {number} */ n) => placeOf(canvas, id, n);
  /** A key as a browser takes it: what nobody uses is done in the text, if that takes letters. */
  const press = async (/** @type {string} */ key, how = {}) => {
    const at = me.box(), ev = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how });
    at.dispatchEvent(ev);
    if (!ev.defaultPrevented && at.localName === 'textarea' && !at.readOnly && at.isConnected) {
      const { selectionStart: a, selectionEnd: b } = at, plain = !ev.metaKey && !ev.ctrlKey;
      if (plain && [...key].length === 1) at.setRangeText(key, a, b, 'end');
      else if (key === 'Backspace') at.setRangeText('', a === b ? Math.max(0, a - 1) : a, b, 'end');
      else if (key === 'Delete') at.setRangeText('', a, a === b ? b + 1 : b, 'end');
      if (plain) at.dispatchEvent(new view.Event('input', { bubbles: true }));
    }
    await quiet();
    return ev;
  };
  /** An event of the clipboard, and what it holds afterwards. */
  const clip = async (/** @type {string} */ type, words = '') => {
    const ev = new view.Event(type, { bubbles: true, cancelable: true }), data = { 'text/plain': words };
    Object.defineProperty(ev, 'clipboardData', { value: { files: [],
      getData: () => data['text/plain'], setData: (/** @type {'text/plain'} */ kind, /** @type {string} */ now) => {
        data[kind] = now;
      } } });
    me.box().dispatchEvent(ev);
    if (!ev.defaultPrevented && type !== 'copy' && !me.box().readOnly) {
      me.box().setRangeText(words, me.box().selectionStart, me.box().selectionEnd, 'end');
      me.box().dispatchEvent(new view.Event('input', { bubbles: true }));
    }
    await quiet();
    return { data, used: ev.defaultPrevented };
  };
  return { ...me, canvas, hand, textBox: box, to, press, clip,
    /** The button goes down before letter `n` of the open text, and moves from place to place. */
    async drag(/** @type {number} */ n, /** @type {[string, number][]} */ ...way) {
      const at = box(), id = at.closest('[data-block-id]').dataset.blockId;
      await hand.down(at, to(id, n));
      hand.send(at, 'pointermove', to(id, n), { buttons: 1 });
      for (const [where, letter] of way) hand.send(at, 'pointermove', to(where, letter), { buttons: 1 });
      await quiet();
      return () => { hand.send(at, 'pointerup', to(...way[way.length - 1])); return quiet(); };
    },
    /** What is marked, as it is drawn: the block and its words. */
    marked: () => (highlights.get('agility')?.ranges ?? []).map((/** @type {Range} */ range) => {
      const at = range.startContainer, node = /** @type {Element} */ (at.nodeType === 3 ? at.parentElement : at);
      ok(canvas.contains(node), 'it is on the page');
      return [node.closest('[data-block-id]')?.getAttribute('data-block-id'), range.toString()];
    }),
    texts: () => me.editor.section.blocks.map((/** @type {any} */ at) => at.heading ?? at.text ?? at.caption),
    note: () => me.editor.querySelector('[data-slot=agility-key-note]').textContent,
    heard: () => me.editor.querySelector('[data-slot=agility-count]').textContent,
  };
}
/** @param {any} t @param {any[]} [blocks] */
const page = async (t, blocks = all()) => drawn(t, await own(t, [], { section: column(blocks) }));
/** The third text is open, and marked from "line" up into the first. @param {any} t @param {any[]} [blocks] */
async function marked(t, blocks) {
  const me = await page(t, blocks);
  await me.open('c');
  await (await me.drag(6, ['a', 6]))();
  deepEqual(me.marked(), [['a', 'line here.'], ['b', B], ['c', 'Third ']]);
  return me;
}

test('a drag down, and one up, marks from letter to letter, and a copy has a line for each text', async (t) => {
  const me = await page(t, [p('a', A), { id: 'b', type: 'heading', level: 2, heading: B }, p('c', C), p('d', D)]);
  await me.open('a');
  const up = await me.drag(6, ['a', 9], ['b', 3], ['c', 5]);
  deepEqual(me.marked(), [['a', 'line here.'], ['b', B], ['c', 'Third']]);
  await up();
  deepEqual(me.marked(), [['a', 'line here.'], ['b', B], ['c', 'Third']]);
  equal(me.heard(), 'Text in 3 blocks selected');
  deepEqual(await me.clip('copy'), { data: { 'text/plain': `line here.\n${B}\nThird` }, used: true });
  await me.press('Escape');
  deepEqual([me.marked(), me.caret(), me.heard()], [[], ['a', A, 6, 6], '']);

  await me.open('d');
  await (await me.drag(6, ['b', 7]))();
  deepEqual(me.marked(), [['b', 'line here.'], ['c', C], ['d', 'Fourth']]);
  equal((await me.clip('copy')).data['text/plain'], `line here.\n${C}\nFourth`);
});

const KEYS = /** @type {[string, object?][]} */ ([['Backspace'], ['Delete'], ['Enter'], ['x'], [' '], ['Dead'],
  ['Process', { keyCode: 229 }], ['Enter', { metaKey: true }], ['Enter', { shiftKey: true }],
  ['Backspace', { altKey: true }], ['x', { metaKey: true }], ['v', { ctrlKey: true }], ['Insert', { shiftKey: true }],
  ['ArrowDown', { shiftKey: true }], ['End', { shiftKey: true }]]);
test('no key, cut, paste or spoken word changes a letter, and the author is told', async (t) => {
  const me = await marked(t), before = me.editor.section, stands = me.marked();
  /** @type {any[]} */ const steps = [];
  me.editor.addEventListener('bp-agility:ops', (/** @type {any} */ ev) => steps.push(ev.detail));
  const still = (/** @type {string} */ what) => {
    deepEqual([me.marked(), me.textBox().value, me.texts()], [stands, C, [A, B, C, D]], what);
    equal(me.note(), ONLY_COPIED[0], what);
    equal(me.textBox().readOnly, true, `${what}: nor can a letter that is composed come in`);
  };
  for (const [key, how] of KEYS) {
    const what = JSON.stringify([key, how]);
    equal((await me.press(key, how)).defaultPrevented, true, what);
    still(what);
  }
  for (const type of ['cut', 'paste']) {
    equal((await me.clip(type, 'one\ntwo')).used, true);
    still(type);
  }
  const spoken = new view.Event('beforeinput', { bubbles: true, cancelable: true });
  me.textBox().dispatchEvent(spoken);
  equal(spoken.defaultPrevented, true);
  deepEqual([steps, me.editor.section], [[], before]);
  // The next Escape closes the text, as ever.
  await me.press('Escape');
  deepEqual([me.marked(), me.caret(), me.note(), me.textBox().readOnly], [[], ['c', C, 6, 6], '', false]);
  await me.press('!');
  await me.press('Escape');
  deepEqual([me.textBox(), me.texts()], [null, [A, B, 'Third !line here.', D]]);
});

test('other keys and commands leave it, and those that are for the caret or the page let it go first', async (t) => {
  const me = await marked(t), stands = me.marked();
  for (const [key, how] of /** @type {[string, object?][]} */ ([['Shift'], ['Meta', { metaKey: true }], ['F5'],
    ['PageDown'], ['c', { metaKey: true }], ['f', { ctrlKey: true }]])) {
    equal((await me.press(key, how)).defaultPrevented, false, key);
    deepEqual(me.marked(), stands, key);
  }
  for (const [key, how] of /** @type {[string, object?][]} */ ([['ArrowLeft'], ['Home'], ['Tab'],
    ['a', { metaKey: true }]])) {
    equal((await me.press(key, how)).defaultPrevented, false, key);
    deepEqual([me.marked(), me.caret(), me.textBox().readOnly], [[], ['c', C, 6, 6], false], key);
    await (await me.drag(6, ['a', 6]))();
    deepEqual(me.marked(), stands);
  }
});

test('Undo takes the page’s last step, as it does without a marking, and Redo brings it back', async (t) => {
  const me = await page(t);
  await me.open('a');
  me.box().setSelectionRange(0, 0);
  await me.press('X');
  await me.press('Escape');
  await me.open('c');
  for (const [how, first] of /** @type {[object, string][]} */ ([[{}, A], [{ shiftKey: true }, `X${A}`]])) {
    if (!me.textBox()) await me.open('c');
    const at = me.textBox().closest('[data-block-id]').dataset.blockId;
    await (await me.drag(3, [at === 'a' ? 'c' : 'a', 2]))();
    notEqual(me.marked().length, 0);
    await me.press('z', { metaKey: true, ...how });
    deepEqual([me.marked(), me.texts()], [[], [first, B, C, D]]);
  }
});

test('words written before the drag are kept as when the text is left', async (t) => {
  const me = await page(t);
  await me.open('c');
  me.box().setSelectionRange(0, 0);
  for (const letter of 'My ') await me.press(letter);
  await (await me.drag(6, ['a', 6]))();
  deepEqual(me.marked().at(-1), ['c', 'My Thi']);
  for (const key of ['Backspace', 'x', 'Enter']) await me.press(key);
  await me.hand.click(me.canvas.querySelector('[data-block-id=b]').firstElementChild, me.to('b', 4));
  deepEqual([me.marked(), me.caret()], [[], ['b', B, 4, 4]]);
  deepEqual(me.texts(), [A, B, `My ${C}`, D]);
  await me.settle();
  deepEqual(me.stored(), me.editor.section);
});

test('letters an app has not answered for yet are all there after the answer, yes or no', async (t) => {
  for (const no of ['', 'no']) {
    const me = drawn(t, await slow(t, all()));
    await me.open('c');
    me.box().setSelectionRange(C.length, C.length);
    me.fail(no);
    await me.press('!');
    await me.press('Enter');
    equal('asks' in me.textBox().dataset, true);
    for (const letter of 'XY') await me.press(letter);
    const { value } = me.textBox();
    await (await me.drag(3, ['a', 6]))();
    deepEqual(me.marked()[0], ['a', 'line here.']);
    for (const key of ['Backspace', 'z']) await me.press(key);
    equal(me.textBox().value, value);
    await me.answer();
    me.fail('');
    ok(!me.textBox() || me.textBox().selectionStart === me.textBox().selectionEnd || me.textBox().readOnly,
      'no letter is marked where the next one would take its place');
    await me.press('Escape');
    await me.press('Escape');
    await me.all();
    const words = me.texts().join('\n');
    ok(words.includes(`${C}!`) && words.includes('XY') && !words.includes('z'), words);
  }
});

test('a step from outside: the marking follows its letters, and never lets a key in when a text goes', async (t) => {
  const me = await marked(t), { editor } = me;
  ok(editor.apply({ op: 'patch-block', id: 'a', set: { text: `Very ${A}` } }));
  await quiet();
  deepEqual(me.marked(), [['a', 'line here.'], ['b', B], ['c', 'Third ']]);
  ok(editor.apply({ op: 'patch-block', id: 'c', set: { text: `The ${C}` } }));
  await quiet();
  deepEqual(me.marked(), [['a', 'line here.'], ['b', B], ['c', 'The Third ']]);
  ok(editor.apply({ op: 'remove-block', id: 'b' }));
  await quiet();
  deepEqual(me.marked(), [['a', 'line here.'], ['c', 'The Third ']]);
  equal((await me.clip('copy')).data['text/plain'], 'line here.\nThe Third ');
  // The text it ended in is gone.
  ok(editor.apply({ op: 'remove-block', id: 'a' }));
  await quiet();
  deepEqual(me.marked(), [['c', 'The Third ']]);
  await me.press('Backspace');
  deepEqual([me.texts(), me.textBox().value], [[`The ${C}`, D], `The ${C}`]);
  await me.press('Escape');
  deepEqual(me.caret(), ['c', `The ${C}`, 10, 10]);
});

test('another page, or the open text taken away, ends it, and a locked page or a window that is left doesn’t',
  async (t) => {
    const me = await marked(t), stands = me.marked();
    me.editor.toggleAttribute('readonly', true);
    await quiet();
    deepEqual(me.marked(), stands);
    await me.press('x');
    me.editor.toggleAttribute('readonly', false);
    await quiet();
    const has = view.document.hasFocus;
    view.document.hasFocus = () => false;
    me.textBox().dispatchEvent(new view.Event('blur'));
    await quiet();
    view.document.hasFocus = has;
    deepEqual([me.marked(), me.textBox().value], [stands, C]);
    ok(me.editor.apply({ op: 'remove-block', id: 'c' }));
    await quiet();
    deepEqual(me.marked(), []);
    equal(highlights.size, 0);

    const other = await marked(t);
    other.editor.section = column([p('n', 'New page.')]);
    await quiet();
    equal(highlights.size, 0);
    deepEqual(other.texts(), ['New page.']);
  });

test('pictures are told of, a list has a line for each item, and pasted here it is the same paragraphs', async (t) => {
  const me = await page(t, [p('a', A), { id: 'img', type: 'figure', src: 'https://example.org/a.png', alt: 'A pier' },
    { id: 'cap', type: 'figure', src: 'https://example.org/b.png', alt: 'A boat', caption: 'The boat' },
    { id: 'go', type: 'action', label: 'Read on', href: '#' },
    { id: 'who', type: 'quote', text: 'Warm water.', attribution: 'The keeper' },
    { id: 'list', type: 'list', items: ['Bring a towel', 'Bring soap'] }, p('d', D)]);
  await me.open('a');
  await (await me.drag(0, ['d', 6]))();
  const copied = (await me.clip('copy')).data['text/plain'];
  deepEqual(copied.split('\n'), [A, 'The boat', 'Read on', 'Warm water.', 'Bring a towel', 'Bring soap', 'Fourth']);
  match(me.note(), /^Only the words were copied, not the pictures/);
  await me.press('Escape');
  await me.press('Escape');
  await me.open('d');
  me.box().setSelectionRange(0, D.length);
  await me.clip('paste', copied);
  deepEqual(me.texts().slice(6), copied.split('\n'));
});

test('what stands in a closed tab or a closed box is not copied, for nobody sees it', async (t) => {
  const me = await page(t, [p('a', A),
    { id: 'tabs', type: 'tabs', tabs: [{ label: 'One', blocks: [p('t1', 'In the open tab.')] },
      { label: 'Two', blocks: [p('t2', 'In the closed tab.')] }] },
    { id: 'shut', type: 'expandable', summary: 'More', blocks: [p('e1', 'In the closed box.')] },
    { id: 'wide', type: 'expandable', summary: 'Most', open: true, blocks: [p('e2', 'In the open box.')] }, p('d', D)]);
  await me.open('a');
  await (await me.drag(0, ['d', 6]))();
  const copied = (await me.clip('copy')).data['text/plain'];
  deepEqual(copied.split('\n'),
    [A, 'One', 'In the open tab.', 'Two', 'More', 'Most', 'In the open box.', 'Fourth']);
});

test('from the end of one text to the start of the next no word is marked, so the caret stays', async (t) => {
  const me = await page(t);
  await me.open('a');
  await (await me.drag(A.length, ['b', 0]))();
  deepEqual([me.marked(), me.caret(), me.heard()], [[], ['a', A, A.length, A.length], '']);
  await me.press('!');
  equal(me.box().value, `${A}!`, 'and letters go in');
});

test('another text that is open, with words the app refused, is left out, and that is told', async (t) => {
  const me = drawn(t, await slow(t, all()));
  await me.open('b');
  me.fail('no');
  await me.press('!');
  await me.press('Escape');
  await me.answer();
  await me.open('d'); // which sends the other once more
  await me.answer();
  await later(60);
  if (me.box().localName !== 'textarea') await me.press('Enter');
  deepEqual([me.boxes(), me.caret()[0]], [[`${B}!`, D], 'd']);
  await (await me.drag(6, ['a', 6]))();
  deepEqual(me.marked(), [['a', 'line here.'], ['c', C], ['d', 'Fourth']]);
  equal((await me.clip('copy')).data['text/plain'], `line here.\n${C}\nFourth`);
  match(me.note(), /^Copied, but without the words of a text that isn’t saved/);
});

test('the right button in the text leaves it, and it ends when the focus goes, or the browser takes the press',
  async (t) => {
    const me = await marked(t), stands = me.marked();
    me.hand.send(me.textBox(), 'pointerdown', me.to('c', 2), { button: 2 });
    deepEqual(me.marked(), stands);
    me.hand.send(me.textBox(), 'pointerdown', me.to('c', 2), { ctrlKey: true });
    deepEqual(me.marked(), [], 'Control and a click is a plain click, but on a Mac');
    await me.open('c');
    await (await me.drag(6, ['a', 6]))();
    deepEqual(me.marked(), stands);
    me.editor.focusBlock('d');
    await quiet();
    deepEqual([me.marked(), highlights.size, me.texts()], [[], 0, [A, B, C, D]]);
    await me.open('c');
    await me.drag(6, ['a', 6]);
    deepEqual(me.marked(), stands);
    me.hand.send(me.textBox(), 'pointercancel', me.to('a', 6));
    deepEqual([me.marked(), me.caret()], [[], ['c', C, 6, 6]]);
  });

test('from a new paragraph that has no block yet, over the text above it', async (t) => {
  const me = await page(t);
  await me.open('b');
  await me.press('End');
  me.box().setSelectionRange(B.length, B.length);
  await me.press('Enter');
  for (const letter of 'New one') await me.press(letter);
  await (await me.drag(3, ['a', 6]))();
  equal((await me.clip('copy')).data['text/plain'], `line here.\n${B}\nNew`);
  await me.press('Backspace');
  await me.press('Escape');
  deepEqual(me.caret(), ['b', 'New one', 3, 3]);
  await me.press('Escape');
  deepEqual(me.texts(), [A, B, 'New one', C, D]);
});

test('what stays the browser’s own: inside one text, out and back, Shift, a letter being composed', async (t) => {
  const me = await page(t);
  await me.open('b');
  await (await me.drag(2, ['b', 9]))();
  deepEqual([me.marked(), me.textBox().readOnly], [[], false]);
  const up = await me.drag(7, ['d', 3], ['b', 11]);
  deepEqual([me.marked(), me.caret()], [[], ['b', B, 7, 11]]);
  await up();
  await me.press('x');
  equal(me.textBox().value, 'Second x here.', 'and a letter takes its place');
  for (const how of [{ shiftKey: true }, { altKey: true }, { button: 2 }]) {
    me.hand.send(me.textBox(), 'pointerdown', me.to('b', 2), how);
    me.hand.send(me.textBox(), 'pointermove', me.to('b', 2), { buttons: 1 });
    me.hand.send(me.textBox(), 'pointermove', me.to('d', 2), { buttons: 1 });
    me.hand.send(me.textBox(), 'pointerup', me.to('d', 2));
    deepEqual(me.marked(), []);
  }
  me.textBox().dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  await (await me.drag(2, ['d', 3]))();
  deepEqual(me.marked(), []);
  me.textBox().dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  await quiet();
});

test('a browser without highlights does as before', async (t) => {
  const { CSS } = win;
  t.after(() => { win.CSS = CSS; });
  win.CSS = { escape: CSS.escape };
  const me = await page(t);
  await me.open('c');
  await (await me.drag(6, ['a', 6]))();
  equal((await me.clip('copy')).used, false);
  await me.press('x');
  equal(me.textBox().value, 'Third xline here.');
});
