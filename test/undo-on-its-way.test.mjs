// The page's own Undo closes an open text only once it is taken. Is it refused, or cancelled while it waits, the text is
// as any other: it stays, and hears what somebody else does to it. On Agility's own page, in an app, and in an app that
// is asked about each step. All of them answer late here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barButton, press } from '../test-support/every-letter-page.mjs';
import { asks, own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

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

// Row 36 in docs/FAULTS.md: the letter is kept, but it brings back what the Undo took.
test('a letter is begun while a late app has the Undo, and the app says yes: the letter isn’t lost', async (t) => {
  const me = await late(t, own);
  await me.open('p1');
  const box = me.text(), end = box.value.length;
  const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
  me.undo();
  await quiet();
  event('compositionstart');
  box.setRangeText('´', end, end, 'end');
  event('input');
  await me.answers(true);
  assert.ok(box.isConnected, 'nothing is drawn under the letter');
  box.setRangeText('é', end, end + 1, 'end');
  event('input');
  event('compositionend');
  await later();
  await me.answers(true);
  assert.equal(me.texts()[1], 'Another paragraph!é');
  assert.equal(me.waiting.length, 0);
});
