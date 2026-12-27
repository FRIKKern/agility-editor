// The page's own Undo closes an open text only once it is taken. Is it refused, or cancelled while it waits, the text is
// as any other: it stays, and hears what somebody else does to it. On Agility's own page, in an app, and in an app that
// is asked about each step. All of them answer late here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barButton, press } from '../test-support/every-letter-page.mjs';
import { asks, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, TEXT = '[data-slot=agility-text]';
const later = () => new Promise((done) => { setTimeout(done, 8); });
/** Where the words are, and who writes there. @type {Record<string, (t: any) => Promise<any>>} */
const PAGES = { ...WAYS, 'a slow app': asks };

/** @param {import('node:test').TestContext} t @param {(t: any) => Promise<any>} way */
async function late(t, way) {
  const me = await way(t), { editor } = me;
  editor.draftStore = undefined;
  // A step of the author's to take back.
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.settle();
  /** @type {((well: boolean) => void)[]} */ const waiting = [];
  let rev = 100;
  editor.contract = '0.2';
  editor.accept = () => new Promise((yes, no) => { waiting.push((well) => well
    ? yes({ rev: String(++rev), field_revs: {} }) : no(new Error('No room'))); });
  editor.refreshValues(); // it is another page to the editor, and that is drawn first
  const texts = () => editor.section.blocks.map((/** @type {any} */ { text }) => text);
  return { ...me, texts, waiting,
    said: () => [...doc.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' '),
    text: () => editor.querySelector(TEXT),
    others(/** @type {string} */ id, /** @type {string} */ text) {
      assert.ok(editor.apply({ op: 'patch-block', id, set: { text } }, 'Changed'), 'the app is asked');
    },
    async answers(/** @type {boolean} */ well) {
      assert.ok(waiting.length, 'the app was asked');
      waiting.shift()?.(well);
      await later();
      await quiet();
    },
    /** The author is asked first, and then their words take the place of the others'. */
    async twice(/** @type {string} */ words) {
      editor.querySelector(TEXT).focus();
      await me.key('Escape');
      await later();
      assert.equal(texts()[1], 'Theirs', 'nobody’s words are written over yet');
      await me.key('Escape');
      while (waiting.length) await this.answers(true);
      assert.equal(texts()[1], words);
    } };
}

for (const [where, way] of Object.entries(PAGES)) {
  for (const other of [false, true]) {
    test(`${where}: Undo waits for another step, which is refused; then somebody else changes ${
      other ? 'another block' : 'that text'}`, async (t) => {
      const me = await late(t, way);
      await me.open('p1');
      const box = me.text();
      me.others('h1', 'Not taken');
      assert.ok(box);
      await me.key('z', { metaKey: true });
      assert.match(me.said(), /Undo after saving/);
      await me.answers(false);
      assert.match(me.said(), /Cancelled 1 queued Undo request/);
      assert.equal(me.waiting.length, 0);
      await me.type(' mine');
      me.others(other ? 'h1' : 'p1', 'Theirs');
      await me.answers(true);
      assert.ok(box.isConnected && doc.activeElement === box, 'the author is still in it');
      assert.equal(box.value, 'Another paragraph! mine');
      assert.equal(me.waiting.length, 0, 'and nothing is sent unasked');
      assert.deepEqual(me.texts(), other ? ['Theirs', 'Another paragraph!'] : ['Draft', 'Theirs']);
      if (other) return;
      assert.match(me.said(), /Somebody else changed this text\. Your own words are still here\./);
      await me.twice('Another paragraph! mine');
    });
  }

  test(`${where}: a letter is begun while Undo is on its way, it is refused, and somebody else changes the text`,
    async (t) => {
      const me = await late(t, way);
      await me.open('p1');
      const box = me.text(), end = box.value.length;
      const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
      me.undo();
      await quiet();
      event('compositionstart');
      box.setRangeText('´', end, end, 'end');
      event('input');
      await me.answers(false);
      me.others('p1', 'Theirs');
      await me.answers(true);
      box.setRangeText('é', end, end + 1, 'end');
      event('input');
      event('compositionend');
      await later();
      assert.ok(box.isConnected && doc.activeElement === box);
      assert.equal(box.value, 'Another paragraph!é');
      assert.equal(me.texts()[1], 'Theirs');
      assert.match(me.said(), /omebody else changed this text/);
      await me.twice('Another paragraph!é');
    });

  for (const undo of [true, false]) {
    test(`${where}: ${undo ? 'yes' : 'no'} to Undo and no to the words after it: the text hears of somebody else`,
      async (t) => {
        const me = await late(t, way);
        await me.open('p1');
        me.undo();
        await quiet();
        await me.type('Z');
        await press(barButton(me.editor));
        await later();
        await me.answers(undo);
        await me.answers(false);
        assert.equal(me.text()?.value, 'Another paragraph!Z', 'refused, it is open still');
        assert.equal(me.texts()[1], undo ? 'Another paragraph' : 'Another paragraph!');
        assert.doesNotMatch(me.said(), /omebody else/, 'the Undo was the author’s own');
        me.others('p1', 'Theirs');
        while (me.waiting.length) await me.answers(true);
        assert.equal(me.texts()[1], 'Theirs');
        assert.equal(me.text()?.value, 'Another paragraph!Z', 'the author’s words are there too');
        assert.match(me.said(), /omebody else changed this text/);
        await me.twice('Another paragraph!Z');
      });
  }

  test(`${where}: Undo is taken: the text closes as it is drawn, and the author writes on in it`, async (t) => {
    const me = await late(t, way);
    await me.open('p1');
    const box = me.text();
    me.undo();
    await quiet();
    assert.ok(box.isConnected && doc.activeElement === box, 'not before');
    await me.answers(true);
    assert.ok(!box.isConnected);
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 17, 17]);
    assert.doesNotMatch(me.said(), /omebody else/);
  });
}

for (const [where, way] of Object.entries(WAYS)) for (const canvas of [false, true]) {
  test(`${where}: Undo in the middle of a word that is composed takes no step: the word is there once after a tap ${
    canvas ? 'on the page' : 'outside'}`, async (t) => {
    const me = await way(t);
    await me.open('p1');
    const box = me.box(), at = box.value.length;
    const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
    event('compositionstart');
    box.setRangeText('Hel', at, at, 'end');
    event('input');
    me.undo();
    await quiet();
    assert.match([...doc.querySelectorAll('[role=status], [role=alert]')].map((each) => each.textContent).join(' '),
      /Finish the letter you are writing first/);
    box.setRangeText('Hello', at, at + 3, 'end');
    event('input');
    event('compositionend');
    if (canvas) box.blur();
    else {
      const button = doc.createElement('button');
      doc.body.append(button);
      button.focus();
    }
    await later();
    await me.settle();
    assert.equal(me.words()[1], 'Another paragraphHello');
    assert.equal(me.editor.querySelector(TEXT)?.value, undefined, 'and no text is open');
  });
}

/** A letter is begun at the end of p1 while Undo is on its way, and the app says yes before it is done.
 * @param {any} t @param {(t: any) => Promise<any>} way */
async function begun(t, way) {
  const me = await late(t, way);
  await me.open('p1');
  const box = me.text(), end = box.value.length;
  const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
  me.undo();
  await quiet();
  event('compositionstart');
  box.setRangeText('´', end, end, 'end');
  event('input');
  await me.answers(true);
  assert.ok(box.isConnected && doc.activeElement === box, 'nothing is drawn under the letter');
  assert.equal(me.texts()[1], 'Another paragraph', 'the Undo is on the page');
  return { ...me, box, end, event,
    /** Finished with Escape, and answered. */
    async stored() {
      assert.equal(me.waiting.length, 0, 'nothing is sent before the author is done');
      await me.key('Escape');
      await later();
      while (me.waiting.length) await me.answers(true);
      return me.texts()[1];
    } };
}
for (const [where, way] of Object.entries(PAGES)) {
  for (const after of [false, true]) {
    test(`${where}: a letter is begun while Undo is on its way, and the app says yes: the letter is there${
      after ? ', also when its last input comes after it is done' : ''}, and what the Undo took isn’t`, async (t) => {
      const me = await begun(t, way), { box, end } = me;
      if (after) me.event('compositionend');
      box.setRangeText('é', end, end + 1, 'end');
      me.event('input');
      if (!after) me.event('compositionend');
      await later();
      assert.deepEqual(me.caret(), ['p1', 'Another paragraphé', 18, 18]);
      await me.type('s');
      assert.equal(await me.stored(), 'Another paragraphés');
    });
  }

  test(`${where}: the same, and the next letter is begun at once: both are there`, async (t) => {
    const me = await begun(t, way), { box, end } = me;
    box.setRangeText('é', end, end + 1, 'end');
    me.event('input');
    me.event('compositionend');
    me.event('compositionstart');
    box.setRangeText('`', end + 1, end + 1, 'end');
    me.event('input');
    await later();
    assert.ok(box.isConnected && doc.activeElement === box, 'the second isn’t cut short');
    box.setRangeText('è', end + 1, end + 2, 'end');
    me.event('input');
    me.event('compositionend');
    await later();
    assert.deepEqual(me.caret(), ['p1', 'Another paragraphéè', 19, 19]);
    assert.equal(await me.stored(), 'Another paragraphéè');
  });

  test(`${where}: the same, and the letter is given up: writing goes on where the Undo was`, async (t) => {
    const me = await begun(t, way), { box, end } = me;
    box.setRangeText('', end, end + 1, 'end');
    me.event('input');
    me.event('compositionend');
    await later();
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 17, 17]);
    await me.type('s');
    assert.equal(await me.stored(), 'Another paragraphs');
  });
}

function beside() {
  const button = doc.createElement('button');
  doc.body.append(button);
  return button;
}
/** A press that the page can be drawn under: the button comes up on what stands there then.
 * @param {Element} at @param {() => void} goes what the browser does as the button goes down */
async function downUp(at, goes) {
  const send = (/** @type {Element} */ on, /** @type {string} */ type) => on.dispatchEvent(Object.assign(
    new view.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }), { isPrimary: true, pointerId: 1 }));
  const canvas = at.closest('[data-slot=agility-canvas]');
  send(at, 'pointerdown');
  goes();
  await later();
  if (canvas) send(canvas, 'pointerup');
  await later();
}
/** Every way out of a text that a word is being composed in, and the block the author is on then. A browser ends the
 * word (`ends`) before the text loses the focus, or after it. A press holds back what is left until the button is up.
 * @type {Record<string, [(me: any, box: HTMLTextAreaElement, ends: () => void) => any, string?]>} */
const OUT = {
  'a tap beside the page': [(me, box, ends) => { ends(); beside().focus(); }],
  'a tap beside the page, and the word ends last': [(me, box, ends) => { beside().focus(); ends(); }],
  'the canvas at once': [(me, box, ends) => { ends(); box.blur(); }],
  'the canvas at once, and the word ends last': [(me, box, ends) => { box.blur(); ends(); }],
  'a press on the canvas': [async (me, box, ends) => {
    const canvas = me.editor.querySelector('[data-slot=agility-canvas]');
    await downUp(canvas, () => { ends(); box.blur(); });
  }],
  'another block at once': [(me, box, ends) => {
    ends();
    me.editor.querySelector('[data-block-id=h1]').focus();
  }, 'h1'],
  'a press on another block': [async (me, box, ends) => {
    const block = me.editor.querySelector('[data-block-id=h1]');
    await downUp(block, () => { ends(); block.focus(); });
  }, 'h1'],
  Tab: [async (me, box, ends) => {
    ends();
    const well = me.key('Tab');
    barButton(me.editor).focus();
    await well;
  }],
  'Escape in the same turn': [async (me, box, ends) => { ends(); await me.key('Escape'); }, 'p1'],
  'Escape a turn later': [async (me, box, ends) => { ends(); await later(); await me.key('Escape'); }, 'p1'],
  'the editor is taken off the page': [(me, box, ends) => { ends(); me.editor.remove(); }],
  'the editor is taken off the page, and the word ends last': [(me, box, ends) => { me.editor.remove(); ends(); }],
};
/** A word is composed in p1 after an Undo that was taken in the middle of it, and the author goes `out`.
 * @param {any} me @param {HTMLTextAreaElement} box @param {string} out @param {() => Promise<void>} answers */
async function goesOut(me, box, out, answers) {
  const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
  const { length } = 'Another paragraph!';
  box.setRangeText('so', length, box.value.length, 'end');
  event('input');
  const [leave, on] = OUT[out];
  await leave(me, box, () => event('compositionend'));
  await later();
  await answers();
  await later();
  const words = me.editor.section.blocks.map((/** @type {any} */ { text }) => text);
  // What the Undo took is there again where the text sent its words before the page was drawn (docs/FAULTS.md, 36).
  assert.match(words[1], /^Another paragraph!?so$/, 'once');
  if (/press|later/.test(out)) assert.equal(words[1], 'Another paragraphso', 'and the Undo is kept');
  assert.equal(me.editor.querySelector(TEXT)?.value, undefined, 'and the text is closed');
  assert.equal(/** @type {any} */ (doc.activeElement?.closest('[data-block-id]'))?.dataset.blockId, on);
}
for (const out of Object.keys(OUT)) {
  for (const [where, way] of Object.entries(WAYS)) {
    test(`${where}: Undo is taken in the middle of a composed word, and then ${out}: the word is there once`,
      async (t) => {
        const me = await way(t);
        await me.open('p1');
        await me.type('!');
        await me.key('Escape');
        await me.settle();
        await me.open('p1');
        const box = me.box(), at = box.value.length;
        const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
        event('compositionstart');
        box.setRangeText('s', at, at, 'end');
        event('input');
        box.setRangeText('', at, at + 1, 'end');
        event('input');
        me.undo();
        await quiet();
        assert.equal(me.words()[1], 'Another paragraph', 'the Undo is on the page');
        await goesOut(me, box, out, me.settle);
      });
  }
  for (const [where, way] of Object.entries(PAGES)) {
    test(`${where} says yes to an Undo in the middle of a composed word, and then ${out}: the word is there once`,
      async (t) => {
        const me = await begun(t, way);
        await goesOut(me, me.box, out, async () => { while (me.waiting.length) await me.answers(true); });
      });
  }
}
