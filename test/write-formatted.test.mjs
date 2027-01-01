// Bold, italic and links are written right in a paragraph on the page (decision 0018). The click, the caret, the marks,
// Undo, Escape and what is stored hold together, and no letter goes in silence.
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { quiet, view } from '../test-support/held-saves.mjs';
import { bold, doc, HREF, italic, link, MIXED, run, writing } from '../test-support/formatted-page.mjs';

const WORDS = 'One two three four five';

test('one click opens a paragraph with marks, with the caret at the letter, also at each edge', async (t) => {
  for (const at of [2, 4, 5, 7, 9, 14, 16, 18, 19, 21, 23]) {
    const me = await writing(t, MIXED(), { draws: true });
    await me.click(at);
    deepEqual(me.place(), [WORDS, at, at], `letter ${at}`);
    equal(me.box(), view.document.activeElement);
    await me.type('x');
    await me.key('Escape');
    equal(me.stored().map((/** @type {any} */ each) => each.text).join(''), `${WORDS.slice(0, at)}x${WORDS.slice(at)}`);
  }
});

test('the open box draws the same marks as the page, and a link in it goes nowhere', async (t) => {
  const me = await writing(t, MIXED());
  await me.open();
  deepEqual(me.drawn(), ['em:two', 'a:four', 'strong:five']);
  const click = new view.MouseEvent('click', { bubbles: true, cancelable: true });
  me.box().querySelector('a').dispatchEvent(click);
  ok(click.defaultPrevented);
});

test('plain words stay in the textarea until the author puts a mark on them', async (t) => {
  const me = await writing(t, 'Another paragraph');
  await me.open(0, 7);
  equal(me.box().localName, 'textarea');
  await me.mod('b');
  notEqual(me.box().localName, 'textarea');
  deepEqual(me.place(), ['Another paragraph', 0, 7], 'the same words are selected');
  equal(me.box(), view.document.activeElement);
  await me.mod('i');
  deepEqual(me.place(), ['Another paragraph', 0, 7]);
  await me.key('Escape');
  deepEqual(me.block(), { id: 'p1', type: 'paragraph',
    content: doc(run('Another', bold, italic), run(' paragraph')) });
  equal(me.canvas.querySelectorAll('[data-slot=agility-text]').length, 0);
  deepEqual([...me.node().querySelectorAll('strong em')].map((each) => each.textContent), ['Another']);
});

test('a mark goes off again with the same keys, and a paragraph without marks is its plain words again', async (t) => {
  const me = await writing(t, 'Another paragraph');
  await me.open(0, 7);
  const before = me.editor.section;
  await me.mod('b');
  await me.mod('b');
  await me.key('Escape');
  deepEqual(me.editor.section, before, 'nothing is changed, and there is no step');
  await me.open(0, 7);
  await me.mod('i');
  await me.mod('i');
  await me.select(17);
  await me.type('!');
  await me.key('Escape');
  deepEqual(me.block(), { id: 'p1', type: 'paragraph', text: 'Another paragraph!' });
});

test('a paragraph that was a document stays one when its last mark goes', async (t) => {
  const me = await writing(t, doc(run('Only ', italic), run('this')));
  await me.open(0, 5);
  await me.mod('i');
  await me.key('Escape');
  deepEqual(me.stored(), [run('Only this')]);
});

test('only marks are changed: it is unsaved while open, and one step in the page', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(0, 3);
  await me.mod('b');
  await me.key('Escape');
  deepEqual(me.stored()[0], run('One', bold));
  me.undo();
  await quiet();
  deepEqual(me.block().content, MIXED());
  me.redo();
  await quiet();
  deepEqual(me.stored()[0], run('One', bold));
});

test('a letter at the end of bold or italic is in it, and one at the end of a link is not', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(7);
  await me.type('!');
  await me.select(19);
  await me.type('?');
  await me.select(25);
  await me.type('.');
  await me.select(17);
  await me.type('-');
  await me.key('Escape');
  deepEqual(me.stored(), [run('One '), run('two!', italic), run(' three '), run('fo-ur', link), run('? '),
    run('five.', bold)]);
});

test('a whole link that is written anew is the link still, with every letter in it', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(14, 18);
  await me.type('book');
  await me.key('Escape');
  deepEqual(me.stored()[3], run('book', link));
});

test('with nothing selected a mark is for what is written next, until the caret moves', async (t) => {
  const me = await writing(t, 'Another paragraph');
  await me.open(7);
  await me.mod('b');
  await me.type(' new');
  await me.mod('b');
  await me.type(' old');
  await me.select(0);
  await me.mod('i');
  await me.select(3);
  await me.type('x');
  await me.key('Escape');
  deepEqual(me.stored(), [run('Anoxther'), run(' new', bold), run(' old paragraph')]);
});

test('Undo and Redo go one step at a time, with the caret where it was', async (t) => {
  const me = await writing(t, 'Another paragraph');
  await me.open(17);
  await me.type('ab');
  await me.select(0, 7);
  await me.mod('b');
  await me.mod('i');
  await me.select(8);
  await me.type('xy');
  const states = [[['Another xyparagraphab', 10, 10], ['strong:Another', 'em:Another']],
    [['Another paragraphab', 8, 8], ['strong:Another', 'em:Another']],
    [['Another paragraphab', 0, 7], ['strong:Another']], [['Another paragraphab', 0, 7], []]];
  const now = () => [me.place(), me.drawn()];
  deepEqual(now(), states[0]);
  for (const state of states.slice(1)) { await me.mod('z'); deepEqual(now(), state); }
  await me.mod('z');
  equal(me.box().value, 'Another paragraph', 'also what was typed before there was a mark');
  deepEqual(me.place().slice(1), [17, 17]);
  await me.mod('z', { shiftKey: true });
  equal(me.box().value, 'Another paragraphab');
  for (const state of [...states].reverse().slice(1)) {
    await me.key('y', { ctrlKey: true });
    deepEqual(me.drawn(), state[1]);
    equal(me.box().value, state[0][0]);
  }
  await me.key('Escape');
  deepEqual(me.stored(), [run('Another', bold, italic), run(' xyparagraphab')]);
});

test('Enter in the middle of a link and of bold: both halves keep their marks', async (t) => {
  const me = await writing(t, doc(run('See '), run('the book', link), run(' and '), run('buy it', bold, italic)));
  await me.open(7);
  await me.key('Enter');
  const { value } = me.box();
  equal(value, ' book and buy it'.trim());
  await me.select(value.indexOf(' it'));
  await me.key('Enter');
  await me.type('now ');
  await me.key('Escape');
  const [, first, second, third] = me.editor.section.blocks;
  deepEqual([first.content, second.content, third.content], [doc(run('See '), run('the', link)),
    doc(run('book', link), run(' and '), run('buy', bold, italic)), doc(run('now it', bold, italic))]);
  me.undo();
  await quiet();
  me.undo();
  await quiet();
  equal(me.editor.section.blocks.length, 3, 'each Enter is a step');
});

test('Backspace across an edge and a cut take what is chosen, and nothing else', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(8);
  await me.erase();
  await me.erase();
  equal(me.box().value, 'One twthree four five');
  await me.select(5, 13);
  const held = await me.take('cut');
  equal(held['text/plain'], 'wthree f');
  match(held['text/html'], /<em>w<\/em>three <a href="https:\/\/example.org\/book">f<\/a>/);
  await me.key('Escape');
  deepEqual(me.stored(), [run('One '), run('t', italic), run('our', link), run(' '), run('five', bold)]);
});

test('an emoji is written and taken away whole', async (t) => {
  const me = await writing(t, doc(run('A '), run('b', bold)));
  await me.open(3);
  await me.type('!');
  await me.paste('👩‍👧');
  await me.type('.');
  deepEqual(me.place(), ['A b!👩‍👧.', 10, 10]);
  await me.erase();
  await me.erase();
  equal(me.box().value, 'A b!');
});

test('an accent written right after bold belongs to the letter it stands on, and the text can be saved', async (t) => {
  const me = await writing(t, 'Cafe');
  await me.open(0, 4);
  await me.mod('b');
  await me.select(4);
  await me.mod('b');
  await me.type('\u0301!');
  await me.key('Escape');
  equal(me.box(), null);
  deepEqual(me.stored(), [run('Cafe\u0301', bold), run('!')]);
  await me.open(0);
  deepEqual(me.drawn(), ['strong:Cafe\u0301']);
});

test('a letter that is composed in bold stays there, and is one step', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(23);
  await me.compose('に', 'にほ', '日本');
  deepEqual(me.place(), [`${WORDS}日本`, 25, 25]);
  deepEqual(me.drawn(), ['em:two', 'a:four', 'strong:five日本']);
  await me.mod('z');
  deepEqual(me.place(), [WORDS, 23, 23]);
  await me.mod('z', { shiftKey: true });
  await me.select(18);
  await me.compose('´', 'é');
  await me.key('Escape');
  deepEqual(me.stored().slice(3), [run('four', link), run('é '), run('five日本', bold)]);
});

test('paste keeps bold, italic and safe links, and every other word as plain words', async (t) => {
  const me = await writing(t, 'Before after');
  await me.open(7);
  await me.paste('Big small here and there, gone. ', '<meta charset=utf-8><style>b{}</style><script>bad()</script>'
    + `<b style="font-weight:normal"><p><b>Big</b> <span style="font-style:italic">small</span> <a href="${HREF}"`
    + ' onclick="bad()">here</a> and <a href="javascript:bad()">there</a>, <code>gone</code>. </p>'
    + '<img src="x" onerror="bad()"></b>');
  await me.key('Escape');
  deepEqual(me.stored(), [run('Before '), run('Big', bold), run(' '), run('small', italic), run(' '),
    run('here', link), run(' and there, gone. after')]);
  await me.open(0);
  await me.paste('Plain ');
  await me.key('Escape');
  equal(me.stored()[0].text, 'Plain Before ');
});

test('several paragraphs are pasted as the textarea takes them, also with marks', async (t) => {
  const me = await writing(t, doc(run('A', bold)));
  await me.open(1);
  await me.paste('One\n\nTwo', '<p>One</p><p><i>Two</i></p>');
  await me.key('Escape');
  deepEqual(me.stored(), [run('A', bold), run('One\n\n'), run('Two', italic)]);
});

test('what stands there with a mark that can’t be written here isn’t opened or flattened', async (t) => {
  const content = doc(run('Some '), run('code', { type: 'code' }));
  const me = await writing(t, content);
  await me.open();
  equal(me.box(), null);
  deepEqual(me.block().content, content);
});

test('the older name of bold is bold, and keeps its spelling', async (t) => {
  const me = await writing(t, doc(run('Very', { type: 'strong' }), run(' new')));
  await me.open(4);
  await me.type('!');
  await me.select(6, 9);
  await me.mod('b');
  await me.key('Escape');
  deepEqual(me.stored(), [run('Very!', { type: 'strong' }), run(' '), run('new', bold)]);
});

test('Windows line ends count as one sign, and a text that isn’t changed is left as it is', async (t) => {
  const content = doc(run('One\r\ntwo'), run(' three', bold));
  const me = await writing(t, content);
  await me.open(7);
  await me.key('Escape');
  deepEqual(me.block().content, content);
  await me.open(7);
  await me.type('!');
  await me.key('Escape');
  deepEqual(me.stored(), [run('One\ntwo!'), run(' three', bold)]);
});

test('an emptied paragraph acts as a plain one does', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(0, 23);
  await me.erase();
  equal(me.box().value, '');
  await me.type('New');
  await me.key('Escape');
  deepEqual(me.stored(), [run('New')]);
});

test('the page is drawn again while the author writes: the words, the marks and the caret stay', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(7);
  await me.type('!');
  const box = me.box();
  me.editor.refreshValues();
  await quiet();
  equal(me.box(), box);
  ok(me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Theirs' } }, 'Theirs'));
  await quiet();
  deepEqual(me.place(), ['One two! three four five', 8, 8]);
  await me.type('?');
  await me.key('Escape');
  deepEqual(me.stored()[1], run('two!?', italic));
});

test('somebody else changes only a mark: it is there if the author wrote nothing, and is never lost in silence',
  async (t) => {
    const me = await writing(t, MIXED()), theirs = doc(run('One two three four '), run('five', bold));
    const change = async () => {
      ok(me.editor.apply({ op: 'paragraph-content', id: 'p1', set: { content: theirs } }, 'Theirs'));
      await quiet();
    };
    await me.open(3);
    await change();
    deepEqual(me.drawn(), ['strong:five']);
    match(me.said(), /Somebody else changed this text/);
    await me.key('Escape');
    deepEqual(me.block().content, theirs);
    me.undo();
    await quiet();
    await me.open(3);
    await me.type('!');
    await change();
    deepEqual(me.drawn(), ['em:two', 'a:four', 'strong:five']);
    await me.key('Escape');
    deepEqual(me.block().content, theirs, 'refused once');
    await me.key('Escape');
    deepEqual(me.stored()[0], run('One! '));
  });

test('an app says no: the words and the marks stay, and go in when it says yes', async (t) => {
  const me = await writing(t, MIXED(), { app: true });
  await me.open(0, 3);
  await me.mod('b');
  me.fail('refused');
  await me.key('Escape');
  await me.settle();
  deepEqual(me.drawn(), ['strong:One', 'em:two', 'a:four', 'strong:five']);
  match(me.said(), /not saved/);
  me.fail('');
  await me.key('Escape');
  await me.settle();
  deepEqual(me.stored()[0], run('One', bold));
});

test('letters written while an app decides keep their marks, after Escape and after Enter', async (t) => {
  const me = await writing(t, MIXED(), { app: true });
  await me.open(23);
  await me.type('!');
  await me.key('Escape');
  await me.type('?');
  await me.settle();
  await me.key('Escape');
  await me.settle();
  deepEqual(me.stored().at(-1), run('five!?', bold));
  await me.open(16);
  await me.key('Enter');
  await me.type('x');
  await me.settle();
  await me.key('Escape');
  await me.settle();
  deepEqual(me.stored().at(-1), run('fo', link));
  const last = me.editor.section.blocks.at(-1);
  equal(last.content.blocks[0].content.map((/** @type {any} */ each) => each.text).join(''), 'xur five!?');
  deepEqual(last.content.blocks[0].content.at(-1), run('five!?', bold));
});

test('the line gets the selected words, turns their marks on and off, and doesn’t close the text', async (t) => {
  const me = await writing(t, 'Another paragraph');
  await me.open(0, 7);
  const line = me.formats(), heard = /** @type {string[]} */ ([]);
  const off = line.onChange((/** @type {string} */ why) => heard.push(why));
  deepEqual(line.range(), [0, 7]);
  deepEqual(line.state(), { bold: false, italic: false, href: '', mixedLink: false });
  line.toggle('bold');
  equal(me.formats(), line, 'the same when the box changes');
  equal(line.box(), me.box());
  equal(line.link('javascript:bad()') !== '', true);
  equal(line.link(HREF), '');
  deepEqual(line.state(), { bold: true, italic: false, href: HREF, mixedLink: false });
  match(me.said(), /Link added/);
  const other = view.document.createElement('div'), field = view.document.createElement('input');
  other.dataset.slot = 'agility-format-line';
  other.append(field);
  me.editor.append(other);
  field.focus();
  await quiet();
  ok(me.box(), 'the text is open');
  deepEqual(line.range(), [0, 7]);
  equal(line.link(''), '');
  line.focus();
  equal(view.document.activeElement, me.box());
  deepEqual(me.place().slice(1), [0, 7]);
  await me.mod('k');
  ok(heard.includes('ask-link') && heard.includes('mark'));
  await me.select(2);
  ok(heard.includes('select'));
  field.focus();
  await quiet();
  me.editor.querySelector('[data-slot=agility-canvas]').focus();
  await quiet();
  equal(me.box(), null, 'the author went elsewhere');
  equal(heard.at(-1), 'close');
  deepEqual(me.stored(), [run('Another', bold), run(' paragraph')]);
  off();
});

test('Cmd+K with the caret in a link takes the whole link', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(16);
  equal(me.formats().state().href, HREF);
  await me.mod('k');
  deepEqual(me.place().slice(1), [14, 18]);
  await me.select(10, 16);
  equal(me.formats().state().mixedLink, true);
});

test('a screen reader meets the same text box, and hears each mark', async (t) => {
  const me = await writing(t, MIXED());
  await me.open(0, 3);
  const box = me.box();
  deepEqual(['role', 'aria-multiline', 'aria-label'].map((name) => box.getAttribute(name)),
    ['textbox', 'true', 'Text text'].map((each, i) => i === 2 ? box.getAttribute('aria-label') : each));
  ok(box.getAttribute('aria-label').endsWith(' text'));
  const polite = () => [...view.document.querySelectorAll('[role=status]')].map((at) => at.textContent).join();
  await me.mod('b');
  match(polite(), /Bold on/);
  await me.mod('b');
  match(polite(), /Bold off/);
  await me.mod('i');
  match(polite(), /Italic on/);
});
