// A picture file copied in Finder comes with its own name as words. The name goes in the open text, as a browser puts
// it, and gives way only when the picture is taken. Each fault a reader found in the tries before this one is here
// (O1-AG-FINDER-PICTURE-01), with a case beside it that must go the other way.
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { heicPhoto, tooManyPixels, unreadable } from '../src/chrome/image-file.js';
import { READY, SAID_NO, undoneWords } from '../src/chrome/picture-said.js';
import { WORDS } from '../src/element/picture-drop.js';
import { createNewPage } from '../src/model/new-page.js';
import { asks, own, quiet, view, WAYS } from '../test-support/held-saves.mjs';
import { file, listens, pictures } from '../test-support/new-picture.mjs';
import { PIXEL } from '../test-support/picture-panel.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
/** @typedef {import('node:test').TestContext} T */
const page = async (/** @type {T} */ t, section = startPage()) =>
  pictures(t, await own(t, PANELS, /** @type {any} */ ({ section })));
const copy = (/** @type {any} */ me) => structuredClone(me.editor.section);
const undo = async (/** @type {any} */ me, side = 'undo') => { me[side](); await quiet(); };
/** All the words on the page and in the open text. */
const text = (/** @type {any} */ me) => JSON.stringify(me.editor.section.blocks.map(
  (/** @type {any} */ { src, ...block }) => block))
  + (doc.activeElement?.localName === 'textarea' ? me.box().value : '');
const times = (/** @type {any} */ me, /** @type {string} */ words) => text(me).split(words).length - 1;
const huge = Buffer.from(PIXEL);
huge.writeUInt32BE(25000, 16);
huge.writeUInt32BE(25000, 20);

for (const [where, id, key] of [['title', 'h1', 'heading'], ['paragraph', 'p1', 'text'], ['caption', 'img', 'caption'],
  ['button', 'a1', 'label']]) {
  for (const [how, name, words] of [['its name', 'Blue café.png', 'Blue café.png'],
    ['its ending hidden', 'Blue café.png', 'Blue café'],
    ['accents stored apart', 'Blue café.png', 'Blue cafe\u0301.png'],
    ['a narrow space', 'Shot 4.48\u202fPM.png', 'Shot 4.48\u202fPM.png']]) {
    test(`pasted in a ${where} with ${how} the picture goes in, and one Undo takes it away`, async (t) => {
      const me = await page(t), start = copy(me), order = me.ids(), at = order.indexOf(id) + 1, open = me.slow();
      await me.open(id);
      const { value } = me.box();
      await me.copied(words, [file(name)], [], 20);
      equal(me.box().value, value + words, 'the name is there until the picture is');
      await open();
      await me.later(300);
      const added = me.ids()[at], after = copy(me);
      deepEqual([me.ids(), me.holds(added), me.given], [order.toSpliced(at, 0, added), true, []]);
      equal(me.block(id)[key] ?? '', value, 'and gone after it');
      equal(times(me, 'Blue') + times(me, 'Shot'), 0);
      await undo(me);
      deepEqual(me.editor.section, start);
      await undo(me, 'redo');
      deepEqual(me.editor.section, after);
      await me.settle();
    });
  }
}

test('in the empty title of a new page, and over words that are chosen', async (t) => {
  const me = await page(t, createNewPage()), start = copy(me);
  await me.open('h1');
  await me.copied('Pine');
  deepEqual([me.ids().length, me.holds(me.ids()[1]), me.block('h1').heading], [3, true, '']);
  await undo(me);
  deepEqual(me.editor.section, start);
  await me.settle();
  const other = await page(t), was = copy(other);
  await other.open('p1');
  other.box().setSelectionRange(0, 5);
  await other.copied('Pine');
  deepEqual([other.block('p1').text, other.holds(other.ids()[2])], [was.blocks[1].text, true]);
  await undo(other);
  deepEqual(other.editor.section, was);
  await other.settle();
});

test('words written before it stay after Undo, and the next Undo takes them', async (t) => {
  const me = await page(t), { text: was } = me.block('p1');
  await me.open('p1');
  await me.type(' and');
  await me.copied('Pine');
  deepEqual([me.block('p1').text, me.holds(me.ids()[2])], [`${was} and`, true]);
  await undo(me);
  deepEqual([me.block('p1').text, me.ids().length], [`${was} and`, 4]);
  await undo(me);
  equal(me.block('p1').text, was);
  await undo(me, 'redo');
  equal(me.block('p1').text, `${was} and`, 'Redo has no name either');
  await me.settle();
});

for (const words of ['New words', '']) {
  test(`in a new paragraph ${words ? 'with' : 'without'} words it lands as a picture alone does`, async (t) => {
    const shapes = [];
    for (const named of [false, true]) {
      const me = await page(t), start = copy(me);
      await me.open('p1');
      await me.key('Enter');
      equal(me.box().dataset.draft, '');
      await me.type(words);
      await (named ? me.copied('Pine') : me.paste());
      const old = start.blocks.map((/** @type {any} */ block) => block.id);
      const fresh = me.ids().filter((/** @type {string} */ id) => !old.includes(id));
      shapes.push(fresh.reduce((/** @type {string} */ all, /** @type {string} */ id, /** @type {number} */ n) =>
        all.replaceAll(id, `new ${n}`), JSON.stringify(me.editor.section)));
      equal(times(me, 'Pine'), 0);
      await undo(me);
      if (words) await undo(me);
      deepEqual(me.editor.section, start);
      await me.settle();
    }
    deepEqual(JSON.parse(shapes[1]), JSON.parse(shapes[0]));
  });
}

test('after a reload Undo doesn’t bring the name either', async (t) => {
  const me = await page(t), start = copy(me);
  await me.open('h1');
  await me.copied('Pine');
  await me.settle();
  await me.reopened();
  const again = /** @type {any} */ (doc.querySelector('bp-agility'));
  equal(again.section.blocks.length, start.blocks.length + 1);
  again.undo();
  await quiet();
  deepEqual(again.section.blocks, start.blocks);
  await me.settle();
});

// 1. The word is there and the author is told.
for (const [how, one, why] of /** @type {[string, File, string][]} */ ([
  ['empty', file('Pine.png', Buffer.alloc(0)), unreadable('Pine.png')],
  ['broken', file('Pine.png', Buffer.from('not a picture')), unreadable('Pine.png')],
  ['too large', file('Pine.png', huge), tooManyPixels('Pine.png', 25000, 25000)],
  ['of a kind no page shows', new view.File(['x'], 'Pine.heic', { type: 'image/heic' }), heicPhoto('Pine.heic')],
])) {
  test(`Pine with a picture that is ${how} stays where it was pasted, and the bar says why`, async (t) => {
    const me = await page(t), start = copy(me), { heading } = me.block('h1');
    await me.open('h1');
    await me.copied('Pine', [one]);
    deepEqual(me.caret(), ['h1', `${heading}Pine`, heading.length + 4, heading.length + 4]);
    deepEqual(me.editor.section, start, 'the text is still open');
    me.said(why);
    await me.key('Escape');
    equal(me.block('h1').heading, `${heading}Pine`);
    await undo(me);
    deepEqual(me.editor.section, start);
    await me.open('h1');
    await me.copied('Pine');
    deepEqual([me.block('h1').heading, me.holds(me.ids()[1])], [heading, true], 'and a good one goes in');
    await me.settle();
  });
}

// 2. An app that takes words, and says yes or no to a picture.
for (const late of [false, true]) for (const yes of [false, true]) {
  test(`an app says ${yes ? 'yes' : 'no'} to the picture ${late ? 'late' : 'at once'}`, async (t) => {
    const me = pictures(t, await asks(t)), start = copy(me);
    let rev = 1;
    me.editor.accept = (/** @type {any[]} */ ops) => {
      const no = !yes && ops.some(({ op }) => op === 'insert-after');
      const answer = () => { if (no) throw new Error('No room'); return { rev: String(++rev) }; };
      return late ? me.later(300).then(answer) : answer();
    };
    await me.open('h1');
    await me.copied('Pine', undefined, [], late ? 2000 : 6500);
    equal(me.block('h1').text, yes ? 'Draft' : 'DraftPine');
    equal(me.ids().length, yes ? 3 : 2);
    if (!yes) return me.said(SAID_NO);
    equal(me.holds(me.ids()[1]), true);
    await undo(me);
    await me.later(400);
    deepEqual(me.editor.section.blocks, start.blocks);
  });
}

test('an app that says no to everything leaves the name in its box', async (t) => {
  const me = pictures(t, await asks(t)), start = copy(me);
  me.fail('refused');
  await me.open('h1');
  await me.copied('Pine', undefined, [], 100);
  await me.answer();
  await me.later(300);
  deepEqual(me.editor.section, start);
  equal(/** @type {any} */ (doc.querySelector('[data-slot=agility-text]')).value, 'DraftPine');
  match(doc.body.textContent, /not saved/);
  me.fail('');
});

// 3.
test('two pictures with two names are two names', async (t) => {
  const me = await page(t), start = copy(me), { heading } = me.block('h1');
  await me.open('h1');
  await me.copied('Pine.png\nOak.png', [file('Pine.png'), file('Oak.png')]);
  deepEqual([me.box().value, me.editor.section], [`${heading}Pine.png\nOak.png`, start]);
  equal(times(me, 'Pine.png'), 1);
  await me.settle();
});

// 4.
test('a picture alone replaces the chosen one from its Alt text, and a name goes in the Alt text', async (t) => {
  const me = await page(t), order = me.ids();
  me.editor.focusBlock('img');
  await quiet();
  const alt = /** @type {any} */ (doc.querySelector('[data-block-type=figure] [name=alt]'));
  alt.focus();
  equal(await me.paste(), true);
  deepEqual([me.given, me.ids()], [['img'], order]);
  alt.focus();
  equal(await me.paste([file('Pine.png')], 'Pine.png'), false);
  deepEqual([me.given, me.ids()], [['img'], order]);
  await me.settle();
});

// 5.
for (const mine of [true, false]) {
  test(`a second editor that ${mine ? 'takes files itself' : 'is as the first'} gets its own picture`, async (t) => {
    const me = await page(t), start = copy(me), second = /** @type {any} */ (doc.createElement('bp-agility'));
    doc.body.append(second);
    second.section = startPage(); // the same ids as in the first one
    let took = 0;
    if (mine) second.addEventListener('paste', (/** @type {Event} */ ev) => { took++; ev.preventDefault(); });
    else listens(t, second);
    second.focusBlock('p1');
    await quiet();
    equal(second.contains(doc.activeElement), true);
    equal(await me.paste(), true);
    deepEqual(me.editor.section, start);
    equal(mine ? took : second.section.blocks.length - start.blocks.length, 1);
    me.editor.focusBlock('p1');
    await quiet();
    await me.paste();
    equal(me.ids().length, start.blocks.length + 1, 'and the first one its own');
    second.remove();
    await me.settle();
  });
}

// 6.
test('words with a picture that isn’t called that, or with more copied, stay words', async (t) => {
  const memo = new view.File(['Memo'], 'memo.txt', { type: 'text/plain' });
  const me = await page(t), start = copy(me), { heading } = me.block('h1');
  for (const [words, one, also = []] of /** @type {[string, File, string[]?][]} */ ([
    ['memo.txt', memo], ['memo', memo], ['image', file('image.png')], ['See Pine.png here', file('Pine.png')],
    ['Pine', file('Pine.png'), ['text/html']], ['Pine', file('Pine.png'), ['text/rtf']], ['pine', file('Pine.png')]])) {
    await me.open('h1');
    await me.copied(words, [one], also, 100);
    deepEqual([me.box().value, me.editor.section], [heading + words, start]);
    await me.key('Escape');
    await me.later(100);
    deepEqual([me.block('h1').heading, me.ids().length], [heading + words, start.blocks.length]);
    await undo(me);
  }
  await me.open('h1');
  await me.copied('Pine');
  equal(me.holds(me.ids()[1]), true);
  await me.settle();
});

test('in an app the page is left to, a name is a word', async (t) => {
  const me = await WAYS['an app'](t);
  me.editor.focusBlock('h1');
  await quiet();
  await me.key('Enter');
  const event = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { files: [file('Pine.png')], types: ['Files', 'text/plain'], getData: () => 'Pine' } });
  me.box().dispatchEvent(event);
  equal(event.defaultPrevented, false);
  await me.settle();
});

// 7.
test('who writes on before and after the name loses no letter, and nothing is there twice', async (t) => {
  const me = await page(t), open = me.slow(), { text: was } = me.block('p1');
  await me.open('p1');
  await me.copied('Pine', undefined, [], 20);
  await me.key('m');
  await me.type(' more');
  me.box().setSelectionRange(0, 0);
  await me.type('So: ');
  await open();
  await me.later(300);
  equal(me.box().value, `So: ${was}Pine more`, 'the text stays open');
  match(me.bar(), new RegExp(READY.slice(0, 22)));
  await me.key('Escape');
  await me.later(300);
  deepEqual([me.block('p1').text, me.holds(me.ids()[2])], [`So: ${was} more`, true]);
  await undo(me);
  deepEqual([me.block('p1').text, me.ids().length], [`So: ${was} more`, 4]);
  await me.settle();
});

test('Enter in the middle of the words leaves both halves, without the name', async (t) => {
  const me = await page(t), open = me.slow(), { text: was } = me.block('p1');
  await me.open('p1');
  me.box().setSelectionRange(4, 4);
  await me.copied('Pine', undefined, [], 20);
  await me.key('Enter');
  await open();
  await me.key('Escape');
  await me.later(300);
  const words = me.editor.section.blocks.filter((/** @type {any} */ { type }) => type === 'paragraph');
  deepEqual(words.map((/** @type {any} */ block) => block.text), [was.slice(0, 4).trim(), was.slice(4).trim()]);
  equal(me.editor.section.blocks.filter(({ id }) => me.holds(id)).length, 1);
  await me.settle();
});

test('when the block is deleted the picture comes where it was, and the name went with it', async (t) => {
  const me = await page(t), open = me.slow(), [h1, p1, ...rest] = me.ids();
  await me.open(p1);
  await me.copied('Pine', undefined, [], 20);
  await me.key('Escape');
  me.editor.apply({ op: 'remove-block', id: p1 });
  await quiet();
  await open();
  await me.later(300);
  const [, added] = me.ids();
  deepEqual([me.ids(), me.holds(added), times(me, 'Pine')], [[h1, added, ...rest], true, 0]);
  await me.settle();
});

for (const how of ['the page', 'the browser']) {
  test(`Undo of ${how} while it is read gives up the picture`, async (t) => {
    const me = await page(t), open = me.slow(), start = copy(me), { text: was } = me.block('p1');
    await me.open('p1');
    await me.copied('Pine', undefined, [], 20);
    if (how === 'the page') await undo(me);
    else {
      me.box().value = was;
      me.box().dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType: 'historyUndo' }));
      await quiet();
    }
    me.said(undoneWords('Pine.png'));
    equal(me.box().value, how === 'the page' ? `${was}Pine` : was);
    await open();
    await me.key('Escape');
    await me.later(300);
    deepEqual([me.block('p1').text, me.ids().length], [how === 'the page' ? `${was}Pine` : was, start.blocks.length]);
    await me.settle();
  });
}

test('who takes the name away and writes a word that begins like it keeps the word', async (t) => {
  const me = await page(t), open = me.slow(), { text: was } = me.block('p1');
  await me.open('p1');
  await me.copied('Pine', undefined, [], 20);
  me.box().setSelectionRange(was.length, was.length + 4);
  await me.key('P');
  await me.type('Pineapple');
  await open();
  await me.key('Escape');
  await me.later(300);
  deepEqual([me.block('p1').text, me.holds(me.ids()[2])], [`${was}Pineapple`, true]);
  await me.settle();
});

for (const [typed, from, left] of /** @type {[string, number, string][]} */ ([['Pineapple', 0, 'Pineapple'],
  ['!', 4, '!']])) {
  test(`closed and opened again, and ${typed} is written ${from ? 'after' : 'over'} the name`, async (t) => {
    const me = await page(t), open = me.slow(), { text: was } = me.block('p1');
    await me.open('p1');
    await me.copied('Pine', undefined, [], 20);
    await me.key('Escape');
    equal(me.block('p1').text, `${was}Pine`, 'the name is kept while the picture is read');
    await me.open('p1');
    me.box().setSelectionRange(was.length + from, was.length + 4);
    await me.type(typed);
    await open();
    await me.key('Escape');
    await me.later(300);
    deepEqual([me.block('p1').text, me.holds(me.ids()[2])], [`${was}${left}`, true]);
    await me.settle();
  });
}

// The text, what is there when the picture is ready, and what is left. The name is pasted last in it, or first.
for (const [had, now, left, at = had.length] of /** @type {[string, string, string, number?][]} */ ([
  ['I saw a Pine ', 'I saw a Pine', 'I saw a Pine '], /* spaces at the ends alone aren't stored again, as on main */
  ['Pine tree', 'Pine tree', 'Pine tree', 0],
  ['I saw a ', 'I saw a Pineapple', 'I saw a Pineapple'], ['I saw a ', 'I saw an Alp Pine', 'I saw an Alp'],
  ['I saw a Pine ', 'I saw a Pine Pine now', 'I saw a Pine  now']])) {
  test(`a word like the name is not taken for it: “${had}” that became “${now}”`, async (t) => {
    const section = startPage(), block = /** @type {any} */ (section.blocks.find(({ id }) => id === 'p1'));
    block.text = had;
    const me = await page(t, section), open = me.slow();
    await me.open('p1');
    equal(me.box().value, had);
    me.box().setSelectionRange(at, at);
    await me.copied('Pine', undefined, [], 20);
    me.box().value = now; // in one step, as Option-Delete, or a word pasted over it
    me.box().dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
    await open();
    await me.key('Escape');
    await me.later(300);
    deepEqual([me.block('p1').text, me.holds(me.ids()[2])], [left, true]);
    await me.settle();
  });
}

test('words changed in another place than the text while it is read are left as they are', async (t) => {
  const me = await page(t), open = me.slow(), { text: was } = me.block('p1');
  await me.open('p1');
  await me.copied('Pine', undefined, [], 20);
  await me.key('Escape');
  me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: `${was}Pine cones` } }); // as a form or a panel does
  await quiet();
  await open();
  await me.later(300);
  deepEqual([me.block('p1').text, me.holds(me.ids()[2])], [`${was}Pine cones`, true]);
  await me.settle();
});

test('the page is asked nothing before the browser has put the name in', async (t) => {
  const me = await page(t), start = copy(me);
  await me.open('h1');
  equal(await me.paste([file('Pine.png')], 'Pine'), false);
  await me.type('!');
  await me.later(300);
  deepEqual([me.editor.section, me.bar().includes('ready for the page')], [start, false]);
  notEqual(me.note(), WORDS.choose);
  ok(doc.querySelector('[data-slot=agility-text]'));
  await me.settle();
});
