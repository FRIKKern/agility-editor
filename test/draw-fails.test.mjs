// The page can't be drawn after a step, on Agility's own page and in an app: the step is saved, the author is told, and
// nothing they can't see is deleted. (test-support/text-owner-told.mjs has the same in a browser.)
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { fieldChange, pageOfTexts } from '../test-support/every-kind-of-text.mjs';
import { asks, own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const STALE = 'Something went wrong. What you see here may be out of date.';
const LAST = 'Another paragraph';

/** How many more drawings fail. Only the blocks of a page being drawn count, not what the bar makes. */
let fails = 0;
const doc = /** @type {any} */ (view.document), make = doc.createElement;
doc.createElement = /** @this {any} */ function (/** @type {string} */ name, /** @type {any[]} */ ...rest) {
  if (fails && name === 'div' && /renderCanvas/.test(new Error().stack ?? '')) {
    fails--;
    throw new Error('not drawn');
  }
  return make.call(this, name, ...rest);
};
/** @type {any[]} */ const reported = [];
Object.defineProperty(globalThis, 'reportError', { configurable: true,
  value: (/** @type {any} */ error) => reported.push(error.message) });
beforeEach(() => { reported.length = fails = 0; });
afterEach(() => { fails = 0; });

/** What the author sees of it, in the bar or in the row at the top. */
function told() {
  const note = doc.querySelector('[data-slot="agility-stale-note"]');
  return note && !note.closest('[hidden]') ? note.textContent : '';
}
const keySaid = () => doc.querySelector('[data-slot="agility-key-note"]').textContent;

for (const [way, mount] of Object.entries(WAYS)) {
  test(`${way}: a text closed with Escape is saved, and the author is told until the next drawing`, async (t) => {
    const me = await mount(t);
    await me.open('p1');
    await me.type(' mine');
    fails = 1;
    await me.key('Escape');
    assert.deepEqual(reported, ['not drawn']);
    assert.equal(me.waiting(), 1, 'a save is on its way');
    assert.equal(told(), STALE);
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', `${LAST} mine`]);
    assert.deepEqual(me.stored(), me.editor.section);
    assert.equal(told(), STALE, 'it is still true');
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    assert.equal(told(), '');
    await me.settle();
    assert.deepEqual(me.words(), ['Draft!', `${LAST} mine`]);
    assert.deepEqual(me.stored(), me.editor.section);
    assert.equal(me.warns(), false);
  });

  test(`${way}: Undo is saved too`, async (t) => {
    const me = await mount(t);
    await me.open('p1');
    await me.type(' mine');
    await me.key('Escape');
    await me.settle();
    fails = 1;
    me.undo();
    await quiet();
    assert.deepEqual(reported, ['not drawn']);
    assert.equal(told(), STALE);
    assert.equal(me.waiting(), 1);
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', LAST]);
    assert.deepEqual(me.stored(), me.editor.section);
  });

  test(`${way}: Enter at the end goes on below, and the next letter is kept`, async (t) => {
    const me = await mount(t);
    await me.open('p1');
    await me.type('!');
    fails = 1;
    await me.key('Enter');
    assert.deepEqual(reported, ['not drawn']);
    await me.type('x');
    await me.key('Delete');
    await me.key('Escape');
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', `${LAST}!`, 'x']);
    assert.deepEqual(me.stored(), me.editor.section);
  });

  test(`${way}: Enter in the middle, a letter and Delete take no block the author can’t see`, async (t) => {
    const me = await mount(t), { editor } = me, split = ['Draft', 'Another', 'paragraph'];
    await me.open('p1');
    me.box().setSelectionRange(7, 7);
    fails = 1;
    await me.key('Enter');
    assert.deepEqual(reported, ['not drawn']);
    assert.deepEqual(me.words(), split);
    const [unseen] = editor.selected;
    assert.equal(editor.querySelector(`[data-block-id="${unseen}"]`), null, 'the chosen block is not on the screen');
    await me.type('x');
    await me.key('Delete');
    assert.deepEqual(me.words(), split);
    const canvas = editor.querySelector('[data-slot="agility-canvas"]');
    canvas.focus();
    await me.key('Delete');
    assert.deepEqual(me.words(), split, 'with the focus on the page itself');
    assert.match(keySaid(), /can’t be seen.*wasn’t deleted/);
    editor.deleteBlock(true);
    assert.deepEqual(me.words(), split, 'from the panel');
    editor.refreshValues();
    assert.equal(told(), '');
    editor.deleteBlock(true);
    await me.settle();
    assert.deepEqual(me.words(), ['Draft', 'Another'], 'once it is seen');
    assert.deepEqual(me.stored(), editor.section);
  });
}

test('Agility’s own page: a save that fails is said beside it', async (t) => {
  const me = await own(t);
  await me.open('p1');
  await me.type(' mine');
  fails = 1;
  await me.key('Escape');
  me.fail('refused');
  await me.settle();
  const error = doc.querySelector('#draft-error');
  assert.match(error.textContent, /not saved/);
  assert.equal(error.closest('[hidden]'), null);
  assert.equal(told(), STALE);
});

test('Agility’s own page: a field’s new value is kept and saved though nothing can be drawn', async (t) => {
  const me = await own(t, [], pageOfTexts()), { editor } = me;
  fails = Infinity;
  assert.equal(editor.apply(fieldChange(editor, 'Other'), 'Edited a field'), true);
  assert.equal(editor.values.ingress, 'Other');
  assert.equal(me.waiting(), 1);
  assert.equal(told(), STALE);
  editor.fields = [{ ...editor.fields[0], title: 'Lead' }];
  assert.equal(editor.fields[0].title, 'Lead');
  await me.settle();
  assert.equal(doc.querySelector('#draft-error').textContent, '');
  assert.equal(editor.values.ingress, 'Other');
});

const unwritten = (/** @type {string} */ what) =>
  `${what} was not written: no text is open. Choose a text and press Enter to write.`;
const ENTERS = /** @type {[string, (me: any) => Promise<void>, string[]][]} */ ([
  ['in the middle', async (me) => { await me.open('p1'); me.box().setSelectionRange(7, 7); },
    ['Draft', 'Another', 'paragraph']],
  ['in a new paragraph', async (me) => { await me.open('p1'); await me.key('Enter'); await me.type('new'); },
    ['Draft', LAST, 'new']],
]);

for (const [way, mount] of Object.entries(WAYS)) {
  for (const [where, go, after] of ENTERS) {
    test(`${way}: Enter ${where}, and then each letter is said not to be written`, async (t) => {
      const me = await mount(t), canvas = me.editor.querySelector('[data-slot="agility-canvas"]');
      await go(me);
      fails = 1;
      await me.key('Enter');
      assert.deepEqual([reported, me.words()], [['not drawn'], after]);
      assert.equal(me.box(), canvas);
      for (const [key, what] of [[' ', 'That space'], ['x', '“x”'], [' ', 'That space'], ['Dead', 'That letter']]) {
        await me.key(key);
        assert.equal(keySaid(), unwritten(what));
      }
      await me.settle();
      assert.deepEqual(me.words(), after);
      assert.deepEqual(me.stored(), me.editor.section);
    });
  }

  for (const key of ['Enter', 'Escape', 'Tab', 'ArrowDown', 'Delete']) {
    test(`${way}: ${key} after an Enter that couldn’t be drawn is no letter, on the screen or read out`, async (t) => {
      const me = await mount(t);
      /** What a screen reader gets, once it has been gathered (src/chrome/said-place.js). */
      const heard = async () => {
        await new Promise((done) => { setTimeout(done, 80); });
        return doc.querySelector('[data-slot="agility-said-aloud"]').textContent;
      };
      await ENTERS[0][1](me);
      fails = 1;
      await me.key('Enter');
      assert.equal(me.box(), me.editor.querySelector('[data-slot="agility-canvas"]'));
      assert.ok((await heard()).includes(STALE), 'what is said is read out');
      await me.key(key);
      assert.doesNotMatch(keySaid(), /was not written/);
      const aloud = await heard();
      assert.doesNotMatch(aloud, /was not written/);
      if (key === 'Delete') assert.match(aloud, /can’t be seen.*wasn’t deleted/);
      assert.deepEqual(me.words(), ENTERS[0][2]);
    });
  }

  for (const [how, press] of /** @type {[string, (me: any) => any][]} */ ([
    ['by key', (me) => me.key('Delete')], ['from the panel', (me) => me.editor.deleteBlock(true)]])) {
    test(`${way}: Delete twice ${how} takes the next block only once it is shown as chosen`, async (t) => {
      const me = await mount(t), { editor } = me;
      const chosen = () => [...editor.querySelectorAll('[data-block-id][aria-selected=true]')]
        .map((node) => node.dataset.blockId);
      await me.open('p1');
      await me.key('Enter');
      await me.type('new');
      await me.key('Escape');
      await me.settle();
      editor.focusBlock('h1');
      await quiet();
      fails = 1;
      await press(me);
      assert.deepEqual([reported, me.words(), chosen()], [['not drawn'], [LAST, 'new'], ['h1']]);
      await press(me);
      assert.deepEqual([me.words(), chosen()], [[LAST, 'new'], ['p1']]);
      assert.equal(keySaid(),
        'This press deleted nothing. Another block is chosen now. Press Delete again to delete it.');
      await press(me);
      assert.deepEqual(me.words(), ['new']);
      await me.settle();
      assert.deepEqual(me.stored(), editor.section);
    });
  }
}

test('letters typed before an app says yes are named, and so is each one after them', async (t) => {
  const me = await asks(t), canvas = me.editor.querySelector('[data-slot="agility-canvas"]');
  await me.open('p1');
  me.box().setSelectionRange(7, 7);
  await me.key('Enter');
  await me.type('xy');
  fails = 1;
  await me.settle();
  assert.deepEqual([reported, me.words()], [['not drawn'], ['Draft', 'Another', 'paragraph']]);
  // The line they are in, as it stood in the box: with the space the text was split at.
  assert.match(doc.body.textContent, /Not written: “xy paragraph”/);
  assert.equal(me.box(), canvas);
  await me.key('z');
  assert.equal(keySaid(), unwritten('“z”'));
});

test('Escape in a new paragraph doesn’t move the focus to the page itself', async (t) => {
  const me = await own(t);
  await me.open('p1');
  await me.key('Enter');
  await me.type('new');
  fails = 1;
  await me.key('Escape');
  assert.deepEqual([reported, me.words()], [['not drawn'], ['Draft', LAST, 'new']]);
  assert.notEqual(me.box(), me.editor.querySelector('[data-slot="agility-canvas"]'));
});

test('no letter is named on a locked page, or on the page itself with nothing chosen', async (t) => {
  const me = await own(t), { editor } = me, canvas = editor.querySelector('[data-slot="agility-canvas"]');
  editor.select([]);
  canvas.focus();
  await me.key('x');
  assert.doesNotMatch(keySaid(), /was not written/);
  await me.open('p1');
  me.box().setSelectionRange(7, 7);
  fails = 1;
  await me.key('Enter');
  assert.equal(me.box(), canvas);
  editor.readOnly = true;
  await quiet();
  await me.key('x');
  assert.doesNotMatch(keySaid(), /was not written/);
});
