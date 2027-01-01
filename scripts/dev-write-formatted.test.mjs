// In Chrome, with a mouse, real keys and a letter that is composed: bold, italic and links are written right in a
// paragraph (decision 0018). Without a browser the rest is in test/write-formatted.test.mjs.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { editor, node, openPage, OPTIONS } from '../test-support/one-click-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const HREF = 'https://example.org/book', MOD = process.platform === 'darwin' ? 4 : 2;
const run = (/** @type {string} */ text, /** @type {any[]} */ ...marks) => ({ type: 'text', text, marks });
const bold = { type: 'bold' }, italic = { type: 'italic' }, link = { type: 'link', href: HREF };
const MIXED = [run('One '), run('two', italic), run(' three '), run('four', link), run(' '), run('five', bold)];
const WORDS = 'One two three four five';
const BLOCKS = [{ id: 'title', type: 'heading', level: 1, heading: 'A year at the bathhouse' },
  { id: 'mixed', type: 'paragraph', content: { blocks: [{ type: 'paragraph', content: MIXED }] } },
  { id: 'plain', type: 'paragraph', text: 'The water comes from the harbour and is warmed by the old engine.' },
  { id: 'last', type: 'paragraph', text: 'The doors close at nine.' }].map((block, i) =>
  ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));

/** @param {any} t */
async function open(t) {
  const tab = await openPage(t, 1440, { blocks: BLOCKS }), { evaluate, send, click, paint } = tab;
  const text = `document.querySelector('[data-slot=agility-text]')`;
  const press = async (/** @type {string} */ key, /** @type {string} */ code, modifiers = 0, letter = '') => {
    // A sign has no number of its own: 33, for "!", is Page Up.
    const how = { key, code, modifiers, windowsVirtualKeyCode: key === 'Enter' ? 13 : key === 'Backspace' ? 8
      : key === 'Escape' ? 27 : /^[a-z0-9 ]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : undefined,
      ...(letter && { text: letter }) };
    await send('Input.dispatchKeyEvent', { type: letter ? 'keyDown' : 'rawKeyDown', ...how });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...how, text: undefined });
    await paint();
  };
  const spot = (/** @type {string} */ id, /** @type {number} */ letter) => evaluate(`(() => {
    const host = ${node(id)}.querySelector('p'), walk = document.createTreeWalker(host, 4);
    let left = ${letter}, at = walk.nextNode();
    while (left >= at.data.length) { left -= at.data.length; at = walk.nextNode(); }
    const range = document.createRange();
    range.setStart(at, left);
    range.setEnd(at, left + 1);
    const r = range.getClientRects()[0];
    return { left: r.left, right: r.right, y: (r.top + r.bottom) / 2 }; })()`);
  return { ...tab, press, spot,
    /** A press on the left or the right half of a letter. */
    async on(/** @type {string} */ id, /** @type {number} */ letter, right = false, typed = '') {
      const { left, right: end, y } = await spot(id, letter);
      await click({ x: left + (end - left) * (right ? 0.75 : 0.25), y }, typed);
      await paint();
    },
    mod: (/** @type {string} */ letter, shift = false) =>
      press(letter, `Key${letter.toUpperCase()}`, MOD + (shift ? 8 : 0)),
    type: async (/** @type {string} */ words) => {
      for (const letter of words) await press(letter, '', 0, letter);
    },
    select: (/** @type {number} */ from, /** @type {number} */ to) =>
      evaluate(`${text}.setSelectionRange(${from}, ${to}); true`),
    place: () => evaluate(`(() => { const box = ${text};
      return box && [box.value, box.selectionStart, box.selectionEnd]; })()`),
    kind: () => evaluate(`${text}?.localName ?? ''`),
    drawn: () => evaluate(`[...${text}.querySelectorAll('a, em, strong')]
      .map((at) => at.localName + ':' + at.textContent)`),
    stored: (/** @type {string} */ id) => evaluate(`(() => { const at = ${editor}.section.blocks
      .find((each) => each.id === ${JSON.stringify(id)}); return at.content?.blocks[0].content ?? at.text; })()`),
    ids: () => evaluate(`${editor}.section.blocks.map((each) => each.id)`) };
}

test('one click in formatted words, and at each edge, puts the caret and the next letter there', OPTIONS, async (t) => {
  const me = await open(t);
  /** @type {unknown[]} */ const wrong = [];
  for (const [letter, right] of /** @type {[number, boolean][]} */ ([[1, false], [4, false], [5, true], [6, true],
    [7, false], [14, false], [15, true], [17, true], [18, false], [19, false], [21, true], [22, true]])) {
    await me.on('mixed', letter, right, 'X');
    const at = letter + Number(right), place = await me.place();
    const want = [`${WORDS.slice(0, at)}X${WORDS.slice(at)}`, at + 1, at + 1];
    if (JSON.stringify(place) !== JSON.stringify(want)) wrong.push([letter, right, place, want]);
    await me.press('Escape', 'Escape');
    await until(me.kind, (kind) => kind === '');
    await me.evaluate(`${editor}.undo(); document.activeElement.blur(); ${editor}.select([]); true`);
    await until(() => me.evaluate(`!document.querySelector('[data-slot=agility-text]')`), Boolean);
  }
  deepEqual(wrong, []);
  equal(await me.evaluate('location.pathname'), '/', 'the link went nowhere');
});

test('the words stand in the same place open and closed, also when a mark turns the box', OPTIONS, async (t) => {
  const me = await open(t), lines = (/** @type {string} */ id) => me.evaluate(`(() => {
    const walk = document.createTreeWalker(${node(id)}.querySelector('p'), 4), all = [];
    for (let at = walk.nextNode(); at; at = walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(at);
      for (const r of range.getClientRects()) all.push([r.left, r.top, r.right, r.bottom].map(Math.round));
    }
    return all; })()`);
  const was = await lines('mixed');
  await me.on('mixed', 9);
  deepEqual(await lines('mixed'), was);
  const high = () => me.evaluate(`Math.round(${node('plain')}.getBoundingClientRect().height)`), closed = await high();
  await me.on('plain', 6);
  equal(await me.kind(), 'textarea');
  const open1 = await high();
  await me.select(4, 9);
  await me.mod('b');
  equal(await me.kind(), 'div');
  deepEqual([closed, open1], [await high(), await high()]);
  deepEqual((await me.place()).slice(1), [4, 9]);
});

test('plain words that get their first mark by key from the line have no frame, as before', OPTIONS, async (t) => {
  const me = await open(t);
  const frame = () => me.evaluate(`(() => { const box = document.querySelector('[data-slot=agility-text]');
    const { outlineColor, outlineStyle, boxShadow } = getComputedStyle(box);
    return [document.activeElement === box, outlineColor, outlineStyle, boxShadow]; })()`);
  const enter = () => me.press('Enter', 'Enter', 0, '\r');
  await me.on('plain', 6);
  await me.select(4, 9);
  const was = await frame();
  deepEqual([was[0], was[3]], [true, 'none']);
  await me.mod('k');
  await me.type('example.org/book');
  await enter();
  equal(await me.kind(), 'div');
  deepEqual(await me.drawn(), ['a:water']);
  deepEqual(await frame(), was);
  await me.type('X');
  deepEqual(await me.place(), ['The X comes from the harbour and is warmed by the old engine.', 5, 5]);
  await me.press('Escape', 'Escape');
  await until(me.kind, (kind) => kind === '');
  await me.on('last', 6);
  await me.select(4, 9);
  await me.press('F10', 'F10', 1);
  equal((await frame())[0], false);
  await me.press('Tab', 'Tab', 8);
  deepEqual([(await frame())[0], await me.place()], [true, ['The doors close at nine.', 4, 9]]);
  await me.press('F10', 'F10', 1);
  await enter();
  deepEqual([await me.kind(), await me.drawn()], ['div', ['strong:doors']]);
  deepEqual(await frame(), was);
});

test('Cmd/Ctrl+B and I, Undo and Redo one at a time, close and open again', OPTIONS, async (t) => {
  const me = await open(t);
  await me.on('plain', 0);
  await me.type('So ');
  await me.select(3, 6);
  await me.mod('b');
  await me.mod('i');
  await me.select(6, 6);
  await me.type('!?');
  deepEqual(await me.drawn(), ['strong:The!?', 'em:The!?']);
  await me.mod('z');
  deepEqual([await me.place(), await me.drawn()], [
    ['So The water comes from the harbour and is warmed by the old engine.', 6, 6], ['strong:The', 'em:The']]);
  await me.mod('z');
  deepEqual([(await me.place()).slice(1), await me.drawn()], [[3, 6], ['strong:The']]);
  await me.mod('z');
  deepEqual([(await me.place()).slice(1), await me.drawn()], [[3, 6], []]);
  await me.mod('z');
  match((await me.place())[0], /^The water/, 'what was typed before there was a mark');
  for (let i = 0; i < 3; i++) await me.mod('z', true);
  deepEqual(await me.drawn(), ['strong:The', 'em:The']);
  await me.press('Escape', 'Escape');
  await until(me.kind, (kind) => kind === '');
  deepEqual((await me.stored('plain')).slice(0, 2), [run('So '), run('The', bold, italic)]);
  await me.on('plain', 4);
  deepEqual(await me.drawn(), ['strong:The', 'em:The']);
  deepEqual((await me.place()).slice(1), [4, 4]);
});

test('letters are typed, taken away and composed in the marks they stand in', OPTIONS, async (t) => {
  const me = await open(t);
  await me.on('mixed', 22, true);
  await me.type('!');
  await me.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
  await me.send('Input.imeSetComposition', { text: '日本', selectionStart: 2, selectionEnd: 2 });
  await me.send('Input.insertText', { text: '日本' });
  await me.paint();
  deepEqual(await me.place(), [`${WORDS}!日本`, 26, 26]);
  deepEqual(await me.drawn(), ['em:two', 'a:four', 'strong:five!日本']);
  await me.select(18, 18);
  await me.type('s');
  await me.press('Backspace', 'Backspace');
  await me.press('Backspace', 'Backspace');
  deepEqual(await me.place(), ['One two three fou five!日本', 17, 17]);
  await me.press('Escape', 'Escape');
  await until(me.kind, (kind) => kind === '');
  deepEqual(await me.stored('mixed'), [run('One '), run('two', italic), run(' three '), run('fou', link), run(' '),
    run('five!日本', bold)]);
});

test('formatted words from a web page keep their three marks, and Enter splits a link in two', OPTIONS, async (t) => {
  const me = await open(t);
  await me.on('last', 0);
  await me.evaluate(`(() => { const data = new DataTransfer();
    data.setData('text/plain', 'Big small book.');
    data.setData('text/html', '<p style="color:red"><b>Big</b> <i>small</i> '
      + '<a href="${HREF}" onclick="window.bad = 1">book</a><img src="/x" onerror="window.bad = 1">.</p>');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true })); return true; })()`);
  await me.paint();
  equal((await me.place())[0], 'Big small book.The doors close at nine.');
  deepEqual(await me.drawn(), ['strong:Big', 'em:small', 'a:book']);
  await me.select(12, 12);
  await me.press('Enter', 'Enter', 0, '\r');
  await until(me.ids, (ids) => ids?.length === 5);
  await me.type('X');
  await me.press('Escape', 'Escape');
  await until(me.kind, (kind) => kind === '');
  const ids = await me.ids(), at = ids.indexOf('last');
  deepEqual((await me.stored('last')).at(-1), run('bo', link));
  const below = await me.stored(ids[at + 1]);
  equal(below.map((/** @type {any} */ each) => each.text).join(''), 'Xok.The doors close at nine.');
  ok(below.some((/** @type {any} */ each) => each.marks.some((/** @type {any} */ mark) => mark.href === HREF)));
  equal(await me.evaluate('window.bad ?? 0'), 0);
});
