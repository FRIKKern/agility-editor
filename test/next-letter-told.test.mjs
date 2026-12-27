// Somebody else's step, or an Undo, takes away the text the author is in, and they write on. What they write then goes
// into no text they didn't choose, and moves or deletes nothing: the bar names it, beside the words that were dropped.
// A screen reader hears it once. Without a browser: keys go to whatever has the focus.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import test from 'node:test';
import { press } from '../test-support/every-letter-page.mjs';
import { asks, own, quiet, view, WAYS } from '../test-support/held-saves.mjs';
import { slow } from '../test-support/slow-app.mjs';

const doc = view.document, UNDO = { metaKey: true };
const note = () => /** @type {any} */ (doc.querySelector('[data-slot=agility-key-note]')).textContent;
const unwritten = (/** @type {string} */ what) =>
  `${what} was not written: no text is open. Choose a text and press Enter to write.`;
const canvasOf = (/** @type {any} */ me) => me.editor.querySelector('[data-slot=agility-canvas]');
const LEFT = ['Draft'], BOTH = ['Draft', 'Another paragraph'];

/** The author is in p1 and has written `words`, and somebody else deletes it. @param {any} me */
async function deleted(me, words = '') {
  await me.open('p1');
  await me.type(words);
  ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  await quiet();
  equal(me.box(), canvasOf(me), 'the canvas has the focus');
}
/** A key, and whether the browser may still do what it does with it. @param {any} me */
async function goes(me, /** @type {string} */ key, props = {}) {
  const event = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...props });
  const free = me.box().dispatchEvent(event);
  await quiet();
  return free;
}

for (const [where, way] of Object.entries(WAYS)) {
  for (const words of ['', ' mine']) {
    test(`${where}: the text${words && ' with new words'} is deleted: what is typed on is named`, async (t) => {
      const me = await way(t);
      await deleted(me, words);
      for (const [key, all] of [['q', 'q'], ['w', 'qw'], [' ', 'qw'], ['e', 'qw e']]) {
        await me.key(key);
        equal(note(), unwritten(`“${all}”`));
        if (words) match(doc.body.textContent ?? '', /Not saved: “mine”/, 'the dropped words stand');
      }
      deepEqual(me.words(), LEFT);
      equal(me.editor.querySelectorAll('[aria-grabbed=true], [data-slot=agility-text]').length, 0);
      await me.key('z', UNDO);
      equal(me.words().length, 2, 'Undo brings the text back');
      deepEqual(me.caret(), ['p1']);
    });
  }

  for (const first of ['', 'q']) {
    test(`${where}: new words are deleted${first && ', a letter is typed'}, and Undo: the next letter is named`,
      async (t) => {
        const me = await way(t);
        await deleted(me, ' mine');
        for (const letter of first) await me.key(letter);
        await me.key('z', UNDO);
        deepEqual(me.caret(), ['p1'], 'the block is chosen, and its text is not open');
        await me.key('e');
        match(note(), /e” was not written: no text is open/);
        deepEqual(me.words(), BOTH);
      });
  }

  test(`${where}: Undo takes their paragraph away, and no block was chosen: the letters are named`, async (t) => {
    const me = await way(t);
    me.editor.select([]);
    await theirs(me);
    await me.open('new');
    await me.key('z', UNDO);
    deepEqual(me.words(), BOTH);
    equal(me.box(), canvasOf(me));
    await me.key('q');
    equal(note(), unwritten('“q”'));
    await me.key('w');
    equal(note(), unwritten('“qw”'));
    deepEqual(me.words(), BOTH);
  });

  test(`${where}: the one right above was chosen when theirs came: after Undo the caret is there`, async (t) => {
    const me = await way(t);
    me.editor.focusBlock('p1');
    await theirs(me);
    await me.open('new');
    await me.key('z', UNDO);
    deepEqual(me.caret(), ['p1', 'Another paragraph', 17, 17]);
  });

  test(`${where}: one further away was chosen when theirs came: the letters are named, not put there`, async (t) => {
    const me = await way(t);
    me.editor.focusBlock('h1');
    await theirs(me);
    await me.open('new');
    await me.key('z', UNDO);
    deepEqual(me.caret(), ['h1'], 'the block is chosen, and no text is open');
    for (const [key, all] of [['q', 'q'], ['w', 'qw']]) {
      await me.key(key);
      equal(note(), unwritten(`“${all}”`));
    }
    deepEqual(me.words(), BOTH);
  });
}

/** Somebody else puts a paragraph in, last. @param {any} me */
async function theirs(me) {
  await quiet();
  const block = { id: 'new', type: 'paragraph', text: 'Theirs' };
  ok(me.editor.apply({ op: 'insert-after', afterId: 'p1', block }, 'Added'));
  await quiet();
}

test('an app takes its time with the Undo that takes the text away, and letters are typed: so are the next named',
  async (t) => {
    const me = await asks(t);
    me.editor.select([]);
    await theirs(me);
    await me.answer();
    await me.open('new');
    me.undo();
    await quiet();
    await me.type('Z');
    equal(me.box().value, 'TheirsZ');
    await me.answer();
    deepEqual(me.words(), BOTH);
    equal(me.editor.querySelector('[data-slot=agility-text]'), null);
    await me.key('q');
    equal(note(), unwritten('“q”'));
  });

/** What a screen reader hears from now on. @param {any} t @returns {string[]} */
function hears(t) {
  /** @type {string[]} */ const heard = [], aloud = doc.querySelector('[data-slot=agility-said-aloud]');
  // Only what comes: what was said before goes after a while, and that is no reading.
  const ear = new view.MutationObserver((all) => heard.push(...all.flatMap(({ addedNodes }) =>
    [...addedNodes].map((each) => each.textContent ?? ''))));
  ear.observe(/** @type {Element} */ (aloud), { childList: true });
  t.after(() => ear.disconnect());
  return heard;
}
/** Letters, each with the time to be read. @param {any} me */
async function slowly(me, /** @type {string} */ letters) {
  for (const letter of letters) {
    await me.key(letter);
    await new Promise((done) => { setTimeout(done, 80); });
  }
}
const letters = (/** @type {string[]} */ heard) => heard.flatMap((each) =>
  each.match(/“.*(?=” was not written)/) ?? []);

test('a trip to the panel, and back without a press: a new row, read out once', async (t) => {
  const me = await own(t), field = doc.createElement('input');
  doc.body.append(field);
  await deleted(me, ' mine');
  const heard = hears(t);
  await slowly(me, 'q');
  field.focus();
  await quiet();
  equal(note(), '“q” was not written: no text was open.', 'the author can’t have read it yet');
  canvasOf(me).focus();
  await slowly(me, 'we');
  equal(note(), unwritten('“we”'));
  deepEqual(letters(heard), ['“q', '“w']);
});

test('after the trip Space picks up the block that Undo brought back', async (t) => {
  const me = await own(t), field = doc.createElement('input');
  doc.body.append(field);
  await deleted(me, ' mine');
  await me.key('z', UNDO);
  await me.key('q');
  field.focus();
  me.editor.focusBlock('p1');
  await quiet();
  await me.key(' ');
  equal(me.editor.querySelectorAll('[aria-grabbed=true]').length, 1);
  await me.key('Escape');
});

test('the page is drawn again between two letters: they are one row, read out once', async (t) => {
  const me = await own(t);
  await deleted(me, ' mine');
  const heard = hears(t);
  await slowly(me, 'q');
  me.editor.refreshValues();
  await slowly(me, 'w');
  equal(note(), unwritten('“qw”'));
  deepEqual(letters(heard), ['“q']);
});

for (const [how, undo] of /** @type {[string, (me: any) => any][]} */ ([
  ['by key', (me) => me.key('z', UNDO)], ['in the bar', (me) => me.undo()]])) {
  test(`Undo ${how}: the next letter is the first of a new row, read out once`, async (t) => {
    const me = await own(t);
    await deleted(me, ' mine');
    const heard = hears(t);
    await slowly(me, 'q');
    await undo(me);
    await quiet();
    await slowly(me, 'we');
    equal(note(), unwritten('“we”'));
    deepEqual(letters(heard), ['“q', '“w']);
  });
}

test('an app says no to the Undo: the row goes on, and is not read out again', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted');
  await quiet();
  await me.answer();
  deepEqual(me.words(), LEFT);
  const heard = hears(t);
  await slowly(me, 'q');
  me.fail('no');
  me.undo();
  await me.answer();
  await slowly(me, 'w');
  equal(note(), unwritten('“qw”'));
  deepEqual(letters(heard), ['“q']);
});

test('a screen reader hears the first letter, and not each one', async (t) => {
  const me = await own(t);
  await deleted(me);
  const heard = hears(t);
  await slowly(me, 'qwe');
  const all = heard.join('\n');
  equal(all.match(/was not written/g)?.length, 1, all);
  match(all, /“q” was not written/);
  equal(note(), unwritten('“qwe”'));
});

test('a space first, a dead key, a composed letter and many letters', async (t) => {
  const me = await own(t);
  await deleted(me);
  for (const [key, what] of [[' ', 'That space'], ['q', '“q”'], ['Dead', '“q…”'], ['é', '“qé”']]) {
    await me.key(key);
    equal(note(), unwritten(what));
  }
  await me.key('Unidentified', { keyCode: 229 });
  equal(note(), unwritten('“qé…”'));
  await me.key('w');
  equal(note(), unwritten('“qé…w”'));
  await me.key('Escape');
  await me.key('Dead');
  equal(note(), unwritten('That letter'));
  await me.key('é');
  equal(note(), unwritten('“é”'), 'Escape ended the row');
  await me.key('Escape');
  for (let i = 0; i < 41; i++) await me.key('a');
  equal(note(), unwritten(`“${'a'.repeat(41)}”`), 'none is cut');
});

test('the arrows, Home and End are the browser’s own there, and the next letter is named', async (t) => {
  const me = await own(t);
  await deleted(me);
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
    equal(await goes(me, key), true, `${key} scrolls the page`);
    equal(me.box(), canvasOf(me), key);
    await me.key('q');
    equal(note(), unwritten('“q”'), key);
  }
});

test('no key moves, sizes or deletes there, and nothing is said of it', async (t) => {
  const me = await own(t);
  await deleted(me);
  const said = note(), before = me.editor.section;
  /** @type {string[]} */ const thrown = [];
  // The window hears of what a listener throws. Whoever sends the key doesn't.
  const hear = (/** @type {any} */ ev) => { thrown.push(ev.message); };
  view.addEventListener('error', hear);
  t.after(() => view.removeEventListener('error', hear));
  for (const [key, props] of /** @type {[string, object][]} */ ([['ArrowUp', { altKey: true }],
    ['ArrowDown', { altKey: true }], ['ArrowLeft', { shiftKey: true }], ['ArrowDown', { shiftKey: true }],
    ['ArrowUp', { altKey: true, shiftKey: true }], ['Delete', {}], ['Backspace', {}], ['Enter', {}]])) {
    await goes(me, key, props);
    deepEqual([thrown, note()], [[], said], key);
  }
  deepEqual(me.editor.section, before);
});

// A guard: it is so without the mend too.
test('the author has gone on to another field: it keeps the focus, and nothing is said of its letters', async (t) => {
  const me = await own(t), field = doc.createElement('input');
  doc.body.append(field);
  await me.open('p1');
  field.focus();
  await quiet();
  ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  await quiet();
  equal(doc.activeElement, field);
  await me.key('q');
  equal(doc.activeElement, field);
  doesNotMatch(note(), /was not written/);
});

test('a press on the empty page ends it: a letter after that is not named', async (t) => {
  const me = await own(t);
  await deleted(me);
  await me.key('q');
  await press(canvasOf(me));
  equal(me.box(), canvasOf(me));
  await me.key('w');
  doesNotMatch(note(), /w” was not written/);
});
