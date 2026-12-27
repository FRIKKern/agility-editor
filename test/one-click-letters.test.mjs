// One click with the mouse opens a text, and the next letter is typed at once: no letter is lost in silence, whatever
// goes on meanwhile. The named moments and work at random are in every-letter.test.mjs and every-letter-app.test.mjs,
// where one click is a way in too. Here is what is its own: where the caret goes, a refusal, a composed letter, Undo,
// and an app that is asked about each step, says no, or takes the block away.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { file, pictures } from '../test-support/new-picture.mjs';
import { draw, LEFT, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { asks, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const later = (ms = 40) => new Promise((done) => { setTimeout(done, ms); });

/** A page that is drawn, with a mouse. @param {any} t @param {(t: any) => Promise<any>} way @param {object} [how] */
async function open(t, way, how) {
  const { getComputedStyle } = view, me = await way(t), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas, how);
  const hand = mouse(view, quiet), node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const words = (/** @type {string} */ id) => node(id).querySelector('textarea') ?? node(id).firstElementChild;
  const said = () => [...view.document.querySelectorAll('[role=status], [role=alert]')]
    .map((at) => at.textContent).join('\n');
  return { ...me, canvas, hand, node, said, textOf: words,
    at: (/** @type {string} */ id, n = 0) => placeOf(canvas, id, n),
    click: (/** @type {string} */ id, n = 0, more = {}) => hand.click(words(id), placeOf(canvas, id, n), more),
    /** The keys as they are pressed, wherever the focus is. */
    async press(/** @type {string} */ letters) {
      for (const letter of letters) { await me.key(letter); await me.type(letter); }
    } };
}

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: the caret goes where the button went down, and the letter with it`, async (t) => {
    const me = await open(t, way);
    await me.click('p1', 7);
    deepEqual(me.caret(), ['p1', 'Another paragraph', 7, 7]);
    await me.press('!');
    await me.click('h1', 2);
    deepEqual(me.caret(), ['h1', 'Draft', 2, 2]);
    await me.press('?');
    await me.settle();
    await me.key('Escape');
    deepEqual(me.words(), ['Dr?aft', 'Another! paragraph']);
    me.undo();
    await quiet();
    deepEqual(me.words(), ['Draft', 'Another! paragraph'], 'each text is one step');
    me.undo();
    await quiet();
    deepEqual(me.words(), ['Draft', 'Another paragraph']);
  });

  test(`${where}: beside the words that are open the caret goes to that end, and nothing is lost`, async (t) => {
    const me = await open(t, way);
    await me.click('p1', 3);
    await me.press('x');
    await me.hand.click(me.node('p1'), { ...me.at('p1'), x: LEFT + 390 });
    deepEqual(me.caret(), ['p1', 'Anoxther paragraph', 18, 18]);
    await me.hand.click(me.node('p1'), { ...me.at('p1'), x: 20 });
    deepEqual(me.caret(), ['p1', 'Anoxther paragraph', 0, 0]);
  });

  test(`${where}: Undo right after a click takes back the last step, and the next letter goes into a text`,
    async (t) => {
      const me = await open(t, way);
      await me.click('p1', 7);
      await me.press('!');
      await me.click('h1', 5);
      await me.key('z', { metaKey: true });
      deepEqual(me.words(), ['Draft', 'Another paragraph']);
      equal(me.box().localName, 'textarea');
      await me.press('?');
      await me.key('Escape');
      equal(me.words().join(' ').match(/\?/g)?.length, 1);
    });

  test(`${where}: beside an emptied text the click never opens the one that comes up in its place`, async (t) => {
    const me = await open(t, way), { hand, node, canvas } = me;
    /** The page moves up when the text goes, so another block is under the mouse. */
    const beside = async (/** @type {string} */ id) => {
      const at = { ...me.at(id), x: 20 }, { elementFromPoint } = view.document;
      view.document.elementFromPoint = () => canvas.querySelector('textarea') ? node(id)
        : [...canvas.querySelectorAll('[data-block-id] > *')].at(-1);
      await hand.click(node(id), at);
      view.document.elementFromPoint = elementFromPoint;
      await later();
      await me.press('New');
      await me.settle();
    };
    // An empty new paragraph below the first text.
    await me.click('h1', 5);
    await me.key('Enter');
    await beside('h1');
    deepEqual([canvas.querySelectorAll('textarea').length, me.words()], [0, ['Draft', 'Another paragraph']]);
    // The first text itself, emptied. Not an article, it gets back its words, and is still the one that was pressed.
    const empty = async () => {
      await me.click('h1', 5);
      me.box().value = '';
      me.box().dispatchEvent(new view.Event('input', { bubbles: true }));
      await beside('h1');
    };
    await empty();
    deepEqual([me.box().closest('[data-block-id]').dataset.blockId, me.words()[1]], ['h1', 'Another paragraph']);
    await me.key('Escape');
    // In an article an emptied paragraph goes.
    const page = me.editor.section;
    page.layout.article = true;
    page.blocks[0].text = 'Draft';
    me.editor.section = page;
    await quiet();
    await empty();
    deepEqual([canvas.querySelectorAll('textarea').length, me.words()], [0, ['Another paragraph']]);
  });

  test(`${where}: with the panel’s form open in a paragraph no click opens its text, on a button there or beside it`,
    async (t) => {
      const me = await open(t, way), { hand, node, at, canvas } = me, { document } = view;
      const form = document.createElement('div'), cancel = document.createElement('button');
      form.setAttribute('role', 'group');
      form.setAttribute('aria-label', 'Edit paragraph');
      // As the form does: it keeps its presses from the canvas.
      form.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      form.append(document.createElement('textarea'), cancel);
      me.editor.focusBlock('p1');
      node('p1').querySelector('p').after(form);
      for (const press of [cancel, node('p1').querySelector('p'), node('p1')]) {
        await hand.click(press, at('p1', 3));
        equal(canvas.querySelectorAll('[data-slot=agility-text]').length, 0);
        equal(form.isConnected, true, 'the form is still there');
      }
      // Cancel takes the form away as it is pressed, and the click ends where the form stood.
      cancel.addEventListener('click', () => form.remove());
      await hand.click(cancel, at('p1', 3));
      deepEqual([form.isConnected, canvas.querySelectorAll('[data-slot=agility-text]').length], [false, 0]);
      await me.click('p1', 3);
      deepEqual(me.caret(), ['p1', 'Another paragraph', 3, 3], 'and then a click writes again');
    });

  test(`${where}: a press never scrolls the page, and a key still does`, async (t) => {
    const me = await open(t, way), { editor, canvas, hand, node, at } = me, { prototype } = view.HTMLElement;
    let scrolled = 0;
    prototype.scrollIntoView = () => { scrolled++; };
    t.after(() => { delete prototype.scrollIntoView; });
    await me.click('p1', 7);
    await me.press('!');
    await me.click('h1', 2);
    equal(me.box().localName, 'textarea');
    await me.key('Escape');
    const grip = async (/** @type {string} */ id, more = {}) => {
      await hand.over(me.textOf(id), { ...at(id), x: at(id).x + Math.random() });
      await hand.click(canvas.querySelector('[data-grip]'), { x: LEFT - 22, y: at(id).y }, more);
    };
    await grip('p1');
    await grip('h1', { shiftKey: true });
    deepEqual(editor.selected, ['h1', 'p1']);
    await hand.click(node('p1').querySelector('p'), at('p1', 3));
    equal(scrolled, 0);
    editor.focusBlock('h1');
    equal(scrolled, 1, 'chosen by key or by the panel it is brought into view');
    editor.select(['h1', 'p1']);
    await mouse(view, quiet, 'touch').click(node('p1').querySelector('p'), at('p1', 3));
    deepEqual([scrolled, editor.selected], [2, ['p1']], 'and by a finger, as before');
  });

  test(`${where}: a refused text keeps its words and its reason, and the new one opens`, async (t) => {
    const me = await open(t, way), { editor } = me;
    await me.click('p1', 7);
    await me.press('!');
    // The editor refuses this one step, as when a rule of the page forbids it.
    const held = editor.accept;
    editor.accept = () => { throw new Error('No'); };
    await me.click('h1', 5);
    editor.accept = held;
    const [box] = me.canvas.querySelectorAll('[data-block-id=p1] textarea');
    equal(box?.value, 'Another! paragraph', 'still open');
    match(box.title, /not saved/);
    match(me.said(), /not saved/);
    deepEqual(me.caret(), ['h1', 'Draft', 5, 5]);
    await me.press('?');
    await me.key('Escape');
    await quiet();
    deepEqual(me.words(), ['Draft?', 'Another! paragraph'], 'and it is sent again with the next step');
  });

  test(`${where}: a letter that is being composed is finished first`, async (t) => {
    const me = await open(t, way);
    await me.click('p1', 17);
    const box = me.box(), compose = (/** @type {string} */ type) =>
      box.dispatchEvent(new view.Event(type, { bubbles: true }));
    compose('compositionstart');
    await me.type('´');
    // The browser ends it as the text loses the focus, and its last form comes after.
    box.addEventListener('blur', () => {
      queueMicrotask(() => {
        box.value = box.value.replace('´', 'é');
        compose('compositionend');
        compose('input');
      });
    }, { once: true });
    const press = me.hand.click(me.textOf('h1'), me.at('h1', 1));
    await press;
    await later();
    deepEqual(me.caret(), ['h1', 'Draft', 1, 1]);
    await me.press('x');
    await me.key('Escape');
    deepEqual(me.words(), ['Dxraft', 'Another paragraphé']);
  });

  test(`${where}: what doesn't open a text: a drag, another button, a key held, a finger, a pen`, async (t) => {
    const me = await open(t, way), { hand, at, canvas } = me;
    const shut = (/** @type {string} */ why) => {
      equal(canvas.querySelectorAll('textarea').length, 0, why);
      me.editor.select([]);
    };
    const from = at('p1', 3);
    await hand.down(me.textOf('p1'), from);
    hand.send(canvas, 'pointermove', { x: from.x + 4, y: from.y }, { buttons: 1 });
    await hand.up(canvas, from);
    shut('moved, and back again');
    for (const more of [{ shiftKey: true }]) { await me.click('p1', 3, more); shut(JSON.stringify(more)); }
    for (const kind of ['touch', 'pen']) {
      await mouse(view, quiet, kind).click(me.textOf('p1'), from);
      deepEqual(me.editor.selected, ['p1'], 'it is chosen, as before');
      shut(kind);
    }
  });

  test(`${where}: formatted words, a text filled from a field, and a page that can’t be edited`, async (t) => {
    const me = await open(t, way), { editor } = me, page = editor.section;
    const line = () => editor.querySelector('[data-slot=agility-key-note]').textContent;
    page.blocks[0] = { id: 'h1', type: 'paragraph', content: [{ type: 'text', text: 'So ' },
      { type: 'text', text: 'warm', marks: [{ type: 'em' }] }] };
    page.blocks[1] = { id: 'p1', type: 'heading', heading: 'Old', binding: { field: 'title' } };
    editor.section = page;
    await quiet();
    const closed = () => equal(me.canvas.querySelectorAll('textarea').length, 0);
    await me.click('h1', 1);
    closed();
    deepEqual(editor.selected, ['h1']);
    await me.click('p1', 1);
    closed();
    match(line(), /^Filled from/);
    page.blocks[1] = { id: 'p1', type: 'heading', heading: 'Old' };
    editor.section = page;
    editor.readOnly = true;
    await quiet();
    await me.click('p1', 1);
    closed();
    equal(line(), 'This page can’t be edited now.');
    editor.readOnly = false;
  });
}

test('an app that is asked about each step: what is typed before it answers goes into the new text', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  await me.click('h1', 2);
  equal(me.waiting(), 1);
  await me.press('a b');
  await me.key('Backspace');
  await me.answer();
  await me.press('c');
  await later();
  deepEqual(me.caret(), ['h1', 'Dra caft', 5, 5]);
  await me.press('!');
  await me.key('Escape');
  await me.settle();
  deepEqual(me.words(), ['Dra c!aft', 'Another! paragraph']);
});

test('while the app decides, a letter that is composed is told to be written again, and pasted words are kept',
  async (t) => {
    for (const how of [{ key: 'Dead' }, { key: 'Process', keyCode: 229 }]) await t.test(how.key, async (t) => {
      const me = await open(t, asks), again = /A letter was not written.*Write it again/;
      await me.click('p1', 7);
      await me.press('!');
      await me.click('h1', 5);
      await me.key(how.key, how);
      match(me.said(), again, 'at once');
      const paste = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { getData: () => 'two words' } });
      me.box().dispatchEvent(paste);
      equal(paste.defaultPrevented, true);
      await me.answer();
      await later();
      deepEqual(me.caret(), ['h1', 'Drafttwo words', 14, 14]);
      match(me.said(), again, 'also when the text is open');
    });
  });

for (const formatted of [false, true]) {
  test('a waiting click keeps Pine ' + (formatted ? 'with formatting' : 'without a picture receiver'), async (t) => {
    const me = await open(t, asks);
    if (formatted) pictures(t, me);
    await me.click('p1', 7);
    await me.press('!');
    await me.click('h1', 2);
    const types = ['Files', 'text/plain'];
    if (formatted) types.push('text/html');
    const clipboardData = { files: [file('Pine.png')], types,
      getData: (/** @type {string} */ type) => type === 'text/html' ? '<b>Pine</b>' : 'Pine' };
    const event = new view.Event('paste', { bubbles: true, cancelable: true });
    me.box().dispatchEvent(Object.assign(event, { clipboardData }));
    await me.answer();
    await later();
    deepEqual(me.caret(), ['h1', 'DrPineaft', 6, 6]);
  });
}

test('the SDK title keeps Pine without a picture receiver', async (t) => {
  const me = await WAYS['an app'](t);
  me.editor.section = createNewPage();
  me.editor.focusBlock('h1');
  await quiet();
  const clipboardData = { files: [file('Pine.png')], types: ['Files', 'text/plain'], getData: () => 'Pine' };
  const event = new view.Event('paste', { bubbles: true, cancelable: true });
  me.box().dispatchEvent(Object.assign(event, { clipboardData }));
  deepEqual(me.caret(), ['h1', 'Pine', 4, 4]);
});

test('a click waiting for its text keeps pasted words and lets a picture with only spaces through', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  await me.click('h1', 5);
  const files = [new view.File([], 'shape.png', { type: 'image/png' })];
  const paste = (/** @type {string} */ words) => me.box().dispatchEvent(
    Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
      { clipboardData: { files, types: ['Files', 'text/plain'], getData: () => words } }));
  equal(paste('  '), true, 'left to the picture handler');
  equal(paste(' here '), false, 'kept for the text');
  await me.answer();
  await later();
  deepEqual(me.caret(), ['h1', 'Draft here ', 11, 11]);
});

test('a second click in the same text before the app answers: the letters after it go where it was', async (t) => {
  for (const [second, want] of /** @type {[number, string][]} */ ([[2, 'Drcdaftab'], [5, 'Draftabcd']])) {
    const me = await open(t, asks);
    await me.click('p1', 7);
    await me.press('!');
    await me.click('h1', 5);
    await me.press('ab');
    await me.click('h1', second);
    await me.press('cd');
    for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
    await me.key('Escape');
    for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
    deepEqual(me.words(), [want, 'Another! paragraph']);
  }
  // In the middle, and the second click further out than the first.
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  await me.click('h1', 1);
  await me.press('ab');
  await me.click('h1', 3);
  await me.press('cd');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  deepEqual(me.caret(), ['h1', 'Dabracdft', 7, 7]);
});

test('a second click in the same text, with blanks written before it: the letters go where it was', async (t) => {
  for (const [id, first, typed, second, want] of /** @type {[string, number, string, number, string][]} */ ([
    ['h1', 5, 'word ', 2, 'DrXaftword'], ['h1', 0, ' word', 2, 'wordDrXaft'], ['h1', 2, 'a  b', 4, 'Dra  bafXt'],
    ['p1', 17, ' ab ', 7, 'AnotherX paragraph ab'], ['p1', 0, ' a  b', 7, 'a  bAnotherX paragraph']])) {
    await t.test(`${JSON.stringify(typed)} in ${id}`, async (t) => {
      const me = await open(t, asks);
      await me.click(id === 'h1' ? 'p1' : 'h1', 1);
      await me.press('!');
      await me.click(id, first);
      await me.press(typed);
      await me.click(id, second);
      await me.press('X');
      for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
      await me.key('Escape');
      for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
      equal(me.words()[Number(id === 'p1')], want);
    });
  }
});

test('a third click in the same text, after a blank: each letter where the click was', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  for (const [at, letters] of /** @type {[number, string][]} */ ([[5, 'word '], [2, 'X'], [4, 'Y']])) {
    await me.click('h1', at);
    await me.press(letters);
  }
  for (let i = 0; i < 6; i++) { await me.answer(); await later(); }
  await me.key('Escape');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  deepEqual(me.words(), ['DrXafYtword', 'Another! paragraph']);
});

test('the same in a heading, where two blanks become one', async (t) => {
  const me = await open(t, asks), { editor } = me, page = editor.section;
  page.blocks[0] = { id: 'h1', type: 'heading', level: 1, heading: 'Draft' };
  editor.section = page;
  await quiet();
  await me.click('p1', 7);
  await me.press('!');
  await me.click('h1', 2);
  await me.press('a  b');
  await me.click('h1', 4);
  await me.press('X');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  await me.key('Escape');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  equal(editor.section.blocks[0].heading, 'Dra bafXt');
});

test('a few quick changes of text in a slow app: a letter after the first answer isn’t lost', async (t) => {
  for (const ms of [20, 200]) {
    const me = await open(t, asks);
    for (const [id, at, letter] of /** @type {[string, number, string][]} */ ([['p1', 7, '!'], ['h1', 5, 'a'],
      ['p1', 0, 'b'], ['h1', 0, 'c']])) {
      await me.click(id, at);
      await me.press(letter);
    }
    await me.answer();
    await later(ms);
    await me.press('d');
    for (let i = 0; i < 6; i++) { await me.answer(); await later(); }
    await me.key('Escape');
    for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
    deepEqual(me.words(), ['cdDrafta', 'bAnother! paragraph'], `${ms} ms after it`);
  }
});

test('a paragraph the app puts in as it answers, under the mouse, gets none of the author’s letters', async (t) => {
  const me = await open(t, asks), { document } = view, was = document.elementFromPoint;
  me.editor.addEventListener('bp-agility:ops', () => me.editor.apply({ op: 'insert-after', afterId: 'h1',
    block: { type: 'paragraph', id: 'app', text: 'From the app' } }, 'App'), { once: true });
  await me.click('p1', 7);
  await me.press('!');
  await me.hand.click(me.node('p1'), { ...me.at('p1'), x: LEFT + 390 });
  await me.press('xy');
  document.elementFromPoint = (x, y) => me.node('app')?.firstElementChild ?? was.call(document, x, y);
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  document.elementFromPoint = was;
  await me.key('Escape');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  deepEqual(me.words(), ['Draft', 'From the app', 'Another! paragraphxy']);
});

test('words pasted on another block that was chosen meanwhile don’t go into the text that waits', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  await me.click('h1', 5);
  await me.press('xy');
  me.editor.focusBlock('p1');
  await quiet();
  const paste = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { files: [], types: ['text/plain'], getData: () => 'PASTED' } });
  me.box().dispatchEvent(paste);
  equal(paste.defaultPrevented, false);
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  await me.key('Escape');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  deepEqual(me.words(), ['Draftxy', 'Another! paragraph']);
});

test('keys that are for a text, before the app has answered: the text still opens, and they are told of', async (t) => {
  for (const name of ['Backspace', 'Delete', 'Enter', 'ArrowLeft', 'Home']) await t.test(name, async (t) => {
    const me = await open(t, asks);
    await me.click('p1', 7);
    await me.press('!');
    await me.click('h1', 5);
    await me.key(name);
    match(me.said(), /Letters are kept, but that key did nothing/);
    await me.press('xy');
    await me.answer();
    // The answer is here, and the text isn't open yet.
    await me.key('Delete');
    await later();
    deepEqual([me.caret(), me.words()], [['h1', 'Draftxy', 7, 7], ['Draft', 'Another! paragraph']]);
  });
  for (const name of ['Escape', 'Tab']) await t.test(name, async (t) => {
    const me = await open(t, asks);
    await me.click('p1', 7);
    await me.press('!');
    await me.click('h1', 5);
    await me.key(name);
    await me.answer();
    await later();
    equal(me.canvas.querySelectorAll('textarea').length, 0, 'the author doesn’t want the text after all');
  });
});

test('the page scrolls while the app decides: the letters go into the text that was pressed', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  await me.hand.click(me.node('p1'), { ...me.at('p1'), x: LEFT + 390 });
  await me.press('xy');
  view.document.elementFromPoint = () => me.node('h1').firstElementChild;
  for (let i = 0; i < 3; i++) { await me.answer(); await later(); }
  equal(me.canvas.querySelectorAll('[data-block-id=h1] textarea').length, 0);
  deepEqual([me.words()[0], me.caret()], ['Draft', ['p1', 'Another! paragraphxy', 20, 20]]);
});

test('the app says no: both texts keep their words, and it is said', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  me.fail('no');
  await me.click('h1', 5);
  await me.press('xy');
  await me.answer();
  await later();
  deepEqual(me.caret(), ['h1', 'Draftxy', 7, 7]);
  equal(me.node('p1').querySelector('textarea').value, 'Another! paragraph');
  match(me.said(), /not saved/);
  me.fail('');
  await me.key('Escape');
  for (let i = 0; i < 4; i++) { await me.settle(); await later(); }
  equal(me.words()[0], 'Draftxy');
  equal((me.node('p1').querySelector('textarea')?.value ?? me.words()[1]), 'Another! paragraph');
});

test('the block is gone, or the page is another, when the app answers: the author is told which words', async (t) => {
  for (const [what, change] of /** @type {[string, (me: any) => void][]} */ ([
    ['the block', (me) => {
      const page = me.editor.section;
      page.blocks = page.blocks.filter((/** @type {any} */ { id }) => id !== 'h1');
      for (const frame of Object.values(page.layout.frames)) delete frame.places?.h1;
      me.editor.section = page;
    }],
    ['the page', (me) => { me.editor.section = me.editor.section; }],
  ])) await t.test(what, async (t) => {
    const me = await open(t, asks);
    await me.click('p1', 7);
    await me.press('!');
    await me.click('h1', 5);
    await me.press('xy');
    change(me);
    await me.answer();
    await later();
    match(me.said(), /Not written: “xy”/);
    equal(me.canvas.querySelectorAll('textarea').length, 0);
  });
});

test('on to a third text before the app has answered: each letter in the text it was typed for', async (t) => {
  const me = await open(t, asks);
  await me.click('p1', 7);
  await me.press('!');
  await me.click('h1', 5);
  await me.press('1');
  await me.click('p1', 0);
  await me.press('2');
  for (let i = 0; i < 6; i++) { await me.answer(); await later(); }
  await me.key('Escape');
  for (let i = 0; i < 3; i++) { await me.answer(); await later(); }
  deepEqual(me.words(), ['Draft1', '2Another! paragraph']);
});
