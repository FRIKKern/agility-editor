// What the author takes back with Undo stays taken back, and the letters they write meanwhile are kept, also when they
// have left the text before the app has answered. A word that is composed then is in undo-on-its-way.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barButton, press } from '../test-support/every-letter-page.mjs';
import { asks, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, TEXT = '[data-slot=agility-text]', P1 = 'Another paragraph';
const later = () => new Promise((done) => { setTimeout(done, 8); });
/** @type {Record<string, (t: any) => Promise<any>>} */ const PAGES = { ...WAYS, 'a slow app': asks };
/** What is written: from where to where, and the words that stand there then.
 * @typedef {[from: number, to: number, words: string]} Put */
const END = P1.length, /** @type {Put[]} */ MARK = [[END, END, '!']], /** @type {Put[]} */ SHORT = [[7, END, '']];
const /** @type {Put[]} */ TWO = [...MARK, [18, 18, '?']], /** @type {Put[]} */ SWAP = [[0, 7, 'One']];

/** The author is in p1 after `steps`, one each, in a page that is asked about each step from then on, and answers when
 * the test lets it. @param {import('node:test').TestContext} t @param {(t: any) => Promise<any>} way
 * @param {Put[]} [steps] */
async function late(t, way, steps = MARK) {
  const me = await way(t), { editor } = me;
  editor.draftStore = undefined;
  const text = () => editor.querySelector(TEXT);
  const event = (/** @type {string} */ type) => text().dispatchEvent(new view.Event(type, { bubbles: true }));
  const put = async (/** @type {Put} */ ...[from, to, words]) => {
    text().setRangeText(words, from, to, 'end');
    event('input');
    await quiet();
  };
  for (const step of steps) {
    await me.open('p1');
    await put(...step);
    await me.key('Escape');
    await me.settle();
  }
  /** @type {((well: boolean) => void)[]} */ const waiting = [];
  let rev = 100;
  editor.contract = '0.2';
  editor.accept = () => new Promise((yes, no) => { waiting.push((well) => well
    ? yes({ rev: String(++rev), field_revs: {} }) : no(new Error('No room'))); });
  editor.refreshValues();
  await me.open('p1');
  const answers = async (/** @type {boolean} */ well) => {
    assert.ok(waiting.length, 'the app was asked');
    waiting.shift()?.(well);
    await later();
    await quiet();
  };
  return { ...me, text, event, put, waiting, answers, p1: () => me.words()[1],
    said: () => [...doc.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' '),
    async undo() { me.undo(); await quiet(); },
    async redo() { me.redo(); await quiet(); },
    all: async () => { while (waiting.length) await answers(true); },
    /** For the panel. */
    async leaves() { await press(barButton(editor)); await later(); },
    /** What is stored after Escape. */
    async stored() {
      await me.key('Escape');
      await later();
      while (waiting.length) await answers(true);
      return me.words()[1];
    } };
}

/** What is written while Undo is on its way: the steps before it, the letters, and what is stored then.
 * @type {Record<string, [Put[], Put[], string]>} */
const WRITTEN = {
  'over marked words': [MARK, [[0, 5, 'Q']], 'Qer paragraph'],
  'over what the Undo takes, and more': [MARK, [[8, 18, 'text']], 'Another text'],
  'over what the Undo takes alone': [MARK, [[END, 18, '?']], 'Another paragraph?'],
  'first and last in the text': [MARK, [[0, 0, 'X'], [19, 19, 'so']], 'XAnother paragraphso'],
  'the very mark that the Undo takes': [MARK, [[18, 18, '!']], 'Another paragraph!'],
  'after words that the Undo brings back': [SHORT, [[7, 7, ' one']], 'Another paragraph one'],
  'over all, and the Undo brings words back below': [SHORT, [[0, 7, 'One']], 'One paragraph'],
  'in the middle of what the Undo changes': [SWAP, [[1, 2, 'k']], 'Anotherk paragraph'],
  'over all of what the Undo changes': [SWAP, [[0, 3, 'My']], 'My paragraph'],
  'after an emoji that begins like the one before': [[[END, END, '😀'], [END, 19, '😁']], [[19, 19, 's']],
    `${P1}😀s`],
};
/** @type {Record<string, (me: any) => Promise<any>>} */ const OUT = {
  'another block': (me) => press(me.editor.querySelector('[data-block-id=h1]')), 'the panel': (me) => me.leaves(),
  'the canvas': (me) => press(me.editor.querySelector('[data-slot=agility-canvas]')), Escape: (me) => me.key('Escape'),
};
for (const [where, way] of Object.entries(PAGES)) {
  for (const [how, [steps, puts, words]] of Object.entries(WRITTEN)) {
    test(`${where}: Undo is on its way, and the author writes ${how}, and stays: ${words}`, async (t) => {
      const me = await late(t, way, steps);
      await me.undo();
      for (const each of puts) await me.put(...each);
      await me.answers(true);
      assert.equal(me.text()?.value, words, 'the text is open, and has both');
      assert.equal(doc.activeElement, me.text());
      assert.equal(me.waiting.length, 0, 'nothing is sent before the author is done');
      assert.equal(await me.stored(), words);
      assert.doesNotMatch(me.said(), /omebody else|other words or formatting/, 'and nothing untrue is said');
    });

    test(`${where}: the same, and the author leaves before the yes: ${words}`, async (t) => {
      const me = await late(t, way, steps);
      await me.undo();
      const undone = me.waiting.length;
      for (const each of puts) await me.put(...each);
      await me.leaves();
      assert.equal(me.waiting.length, undone, 'the words wait for the first answer');
      await me.all();
      assert.equal(me.p1(), words);
      assert.equal(me.text(), null, 'and the text is closed');
      assert.doesNotMatch(me.said(), /omebody else|other words or formatting/);
    });
  }

  test(`${where}: the words are one step after the Undo: Undo takes them, and Redo brings them`, async (t) => {
    const me = await late(t, way);
    await me.undo();
    await me.put(0, 5, 'Q');
    await me.leaves();
    await me.all();
    await me.undo();
    await me.all();
    assert.equal(me.p1(), P1, 'what the first Undo made');
    await me.redo();
    await me.all();
    assert.equal(me.p1(), 'Qer paragraph');
  });

  test(`${where}: Redo is on its way, and the author writes over marked words: both are there`, async (t) => {
    const me = await late(t, way);
    await me.undo();
    await me.all();
    await me.redo();
    await me.put(0, 5, 'Q');
    await me.answers(true);
    assert.equal(await me.stored(), 'Qer paragraph!');
  });

  for (const left of [false, true]) {
    test(`${where}: a no to the Undo leaves the text as it was written${left ? ', also when it is left' : ''}`,
      async (t) => {
        const me = await late(t, way);
        await me.undo();
        await me.put(0, 5, 'Q');
        if (left) await me.leaves();
        await me.answers(false);
        if (!left) assert.equal(me.text()?.value, 'Qer paragraph!');
        assert.equal(left ? (await me.all(), me.p1()) : await me.stored(), 'Qer paragraph!');
      });
  }

  test(`${where}: two Undos, and letters after the first yes, and after the second: both hold`, async (t) => {
    const me = await late(t, way, TWO);
    await me.undo();
    await me.undo();
    await me.type('s');
    await me.answers(true);
    assert.deepEqual(me.caret(), ['p1', `${P1}!s`, 19, 19]);
    await me.type('o');
    await me.answers(true);
    assert.deepEqual(me.caret(), ['p1', `${P1}so`, 19, 19], 'the author is in it still');
    assert.doesNotMatch(me.said(), /omebody else/, 'the Undo was the author’s own');
    await me.type('n');
    assert.equal(await me.stored(), `${P1}son`);
  });

  test(`${where}: two Undos, and nothing is written: the caret stays, and nobody else is blamed`, async (t) => {
    const me = await late(t, way, TWO);
    await me.undo();
    await me.undo();
    await me.all();
    assert.deepEqual(me.caret(), ['p1', P1, END, END]);
    assert.doesNotMatch(me.said(), /omebody else/);
  });

  test(`${where}: two Undos, a yes and a no: only the first holds`, async (t) => {
    const me = await late(t, way, TWO);
    await me.undo();
    await me.undo();
    await me.type('s');
    await me.answers(true);
    await me.answers(false);
    assert.deepEqual(me.caret(), ['p1', `${P1}!s`, 19, 19]);
    assert.equal(await me.stored(), `${P1}!s`);
  });

  for (const between of [true, false]) {
    const when = between ? 'between' : 'after';
    test(`${where}: two Undos, and a composed letter is done ${when} the answers`, async (t) => {
      const me = await late(t, way, TWO), box = me.text();
      await me.undo();
      await me.undo();
      me.event('compositionstart');
      await me.put(19, 19, '´');
      await me.answers(true);
      if (!between) await me.answers(true);
      assert.ok(box.isConnected && doc.activeElement === box, 'nothing is drawn under the letter');
      await me.put(19, 20, 'é');
      me.event('compositionend');
      await later();
      if (between) {
        assert.deepEqual(me.caret(), ['p1', `${P1}!é`, 19, 19]);
        await me.answers(true);
      }
      assert.deepEqual(me.caret(), ['p1', `${P1}é`, 18, 18], 'the author is in it still');
      assert.equal(me.waiting.length, 0);
      await me.type('s');
      assert.equal(await me.stored(), `${P1}és`);
      assert.doesNotMatch(me.said(), /omebody else/);
    });
  }

  test(`${where}: the page is locked as the Undo is on its way: the words wait, and the Undo holds`, async (t) => {
    const me = await late(t, way);
    await me.undo();
    await me.type('so');
    await me.leaves();
    me.editor.readOnly = true;
    await me.all();
    me.editor.readOnly = false;
    await later();
    await me.all();
    assert.equal(me.p1(), `${P1}so`);
  });

  test(`${where}: somebody else changes the text after the Undo: neither is written over unasked`, async (t) => {
    const me = await late(t, way);
    await me.undo();
    await me.put(0, 5, 'Q');
    await me.answers(true);
    assert.ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } }, 'Changed'));
    await me.answers(true);
    assert.equal(me.p1(), 'Theirs');
    assert.equal(me.text()?.value, 'Qer paragraph');
    assert.match(me.said(), /Somebody else changed this text\. Your own words are still here\./);
    await me.key('Escape');
    assert.equal(me.p1(), 'Theirs', 'the author is asked first');
    assert.equal(await me.stored(), 'Qer paragraph');
  });

  test(`${where}: another block is chosen before the yes, or a press on the canvas: the Undo holds`, async (t) => {
    for (const at of ['[data-block-id=h1]', '[data-slot=agility-canvas]']) {
      const me = await late(t, way);
      await me.undo();
      await me.put(0, 5, 'Q');
      await press(me.editor.querySelector(at));
      await later();
      await me.all();
      assert.equal(me.p1(), 'Qer paragraph', at);
      assert.equal(me.text(), null);
    }
  });

  for (const [out, go] of Object.entries(OUT)) {
    test(`${where}: two Undos, letters, and the text is left by ${out}`, async (t) => {
      for (const steps of [TWO, MARK]) {
        const me = await late(t, way, steps);
        for (const does of [me.undo, me.undo, () => me.put(0, 5, 'Q'), () => go(me), me.all]) await does();
        assert.deepEqual([me.p1(), me.text()], ['Qer paragraph', null]);
      }
    });

    test(`${where}: a new paragraph is left by ${out} before the yes`, async (t) => {
      const me = await late(t, way);
      for (const does of [() => me.key('Enter'), me.undo, () => me.type('New'), () => go(me), me.all]) await does();
      assert.deepEqual(me.words().slice(1), [P1, 'New']);
    });
  }

  test(`${where}: two Undos, and the text is finished with nothing new: what is written after them is stored`,
    async (t) => {
      const me = await late(t, way, TWO);
      for (const does of [me.undo, me.undo, () => me.key('Escape'), me.all, () => me.type('s')]) await does();
      assert.equal(await me.stored(), `${P1}s`);
    });

  test(`${where}: the author is back in the text before the yes: it stays open`, async (t) => {
    const me = await late(t, way);
    for (const does of [me.undo, () => me.put(0, 5, 'Q'), () => OUT['another block'](me)]) await does();
    me.text().focus();
    await me.answers(true);
    assert.deepEqual(me.caret(), ['p1', 'Qer paragraph', 1, 1]);
  });

  test(`${where}: the Undo takes the block itself: the letters are named`, async (t) => {
    const me = await late(t, way);
    await me.key('Enter');
    await me.type('New');
    await me.stored();
    const ids = me.editor.section.blocks.map((/** @type {any} */ { id }) => id);
    await me.open(ids[2]);
    await me.undo();
    await me.type('xyz');
    await me.all();
    assert.equal(me.editor.section.blocks.length, ids.length - 1);
    assert.match(me.said(), /xyz/);
  });
}
