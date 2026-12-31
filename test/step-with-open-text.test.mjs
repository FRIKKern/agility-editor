// An agent's step is not another page. A text that is open stays open with its words, a letter that is being composed
// lands whole, and Undo puts the caret back. A page that really is replaced closes the text, and says so.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, TEXT = '[data-slot=agility-text]';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const patch = (/** @type {string} */ id, /** @type {string} */ text) => ({ op: 'patch-block', id, set: { text } });

/** Agility's own page, with an agent. `h1` is "Draft", `p1` is "Another paragraph".
 * @param {import('node:test').TestContext} t */
async function page(t) {
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor() { live = this; this.open = true; }
    tell(/** @type {any} */ change) { if (this.open) this.onmessage?.({ data: JSON.stringify(change) }); }
    close() { this.open = false; }
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const me = await own(t, [], /** @type {any} */ ({ watch: true })), { editor } = me;
  const block = (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ at) => at.id === id);
  const texts = () => editor.section.blocks.map((/** @type {any} */ { text }) => text);
  const boxes = () => [...editor.querySelectorAll(TEXT)];
  const said = () => [...editor.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ');
  const change = (/** @type {any} */ op) => { assert.ok(editor.apply(op, 'Changed'), 'the change is taken'); };
  return { ...me, block, texts, boxes, said, change,
    /** The agent's step, as the server tells of it. It waits by itself while the author is in a text.
     * @param {any} op */
    async agent(op) {
      const prevRev = me.version(), was = editor.section;
      me.elsewhere((/** @type {any} */ stored) => {
        if (op.op === 'remove-block') {
          stored.section.blocks = stored.section.blocks.filter((/** @type {any} */ { id }) => id !== op.id);
          for (const { places } of /** @type {any[]} */ (Object.values(stored.section.layout.frames))) {
            if (places) delete places[op.id];
          }
        } else Object.assign(stored.section.blocks.find((/** @type {any} */ { id }) => id === op.id), op.set);
      });
      live.tell({ prevRev, rev: me.version(), actor: 'agent', start: false, patch: op });
      await later();
      assert.notDeepEqual(editor.section, was, 'the step is taken');
    },
    /** The author has written " mine" in the text, somebody else changed it, and the author has left it: refused. */
    async refused(/** @type {string} */ id) {
      await me.open(id);
      await me.type(' mine');
      change(patch(id, 'Theirs'));
      await quiet();
      me.box().blur();
      await later();
      await me.settle();
      const [box] = boxes();
      assert.match(box.title, /not saved: somebody else changed this text/);
      assert.ok(doc.activeElement !== box, 'the author has left it');
      return box;
    } };
}

test('a refused text the author has left stays open with its words when an agent changes another block', async (t) => {
  const me = await page(t), box = await me.refused('p1');
  await me.agent(patch('h1', 'By an agent'));
  await me.agent(patch('h1', 'By an agent again'));
  assert.ok(box.isConnected && me.boxes().length === 1, 'the same text is open');
  assert.equal(box.value, 'Another paragraph mine');
  assert.doesNotMatch(me.said(), /replaced|Dropped/);
  box.focus();
  await me.key('Escape');
  await me.settle();
  assert.deepEqual(me.texts(), ['By an agent again', 'Another paragraph mine']);
  assert.deepEqual(me.stored(), me.editor.section, 'and it is stored');
});

test('the agent changes the refused text itself: it stays, and is refused once more before it takes the place',
  async (t) => {
    const me = await page(t), box = await me.refused('p1');
    await me.agent(patch('p1', 'By an agent'));
    assert.ok(box.isConnected);
    assert.equal(box.value, 'Another paragraph mine');
    assert.match(me.said(), /Somebody else changed this text\. Your own words are still here\./);
    box.focus();
    await me.key('Escape');
    assert.equal(me.block('p1').text, 'By an agent', 'nobody’s words are written over yet');
    await me.key('Escape');
    assert.equal(me.block('p1').text, 'Another paragraph mine');
  });

for (const [where, op, after] of /** @type {[string, any, string[]][]} */ ([
  ['another block', patch('h1', 'By an agent'), ['By an agent', 'Another paragraph', 'New']],
  ['the block above it, away', { op: 'remove-block', id: 'p1' }, ['Draft', 'New']]])) {
  test(`a new paragraph that wasn’t taken and was left lands with an agent’s step in ${where}`, async (t) => {
    const me = await page(t), { editor } = me;
    await me.open('p1');
    await me.key('Enter');
    await me.type('New');
    const box = me.box();
    editor.readOnly = true;
    box.blur();
    await later();
    assert.match(box.title, /not saved: the editor is read-only/);
    editor.readOnly = false;
    assert.ok(box.isConnected, 'it waits, open');
    // The page is drawn with the step, and the words are sent again.
    await me.agent(op);
    await me.settle();
    assert.deepEqual(me.texts(), after);
    assert.doesNotMatch(me.said(), /Dropped/);
    assert.deepEqual(me.stored(), editor.section, 'and it is stored');
  });
}

for (const [how, replace] of /** @type {[string, (me: any) => unknown][]} */ ([
  ['another page is set', ({ editor }) => { editor.section = { ...editor.section, id: 'other' }; }],
  ['the same page is set again', ({ editor }) => { editor.section = editor.section; }],
  ['Load newer version', async (me) => {
    me.fail('conflict');
    me.change(patch('h1', 'More'));
    await me.settle();
    me.fail('');
    assert.ok(me.boxes().length === 1, 'it is open until then');
    await me.renew();
    await me.settle();
  }]])) for (const kind of ['refused, and left', 'the author is in it']) {
  test(`the page is replaced: ${how}. An open text closes, and the author is told (${kind})`, async (t) => {
    const me = await page(t);
    /** @type {any} */ let box;
    if (kind === 'refused, and left') box = await me.refused('p1');
    else {
      await me.open('p1');
      await me.type(' mine');
      box = me.box();
    }
    // An agent's step first: it isn't what closes it. While the author is in the text it waits by itself.
    if (kind === 'refused, and left') await me.agent(patch('h1', 'By an agent'));
    assert.ok(box.isConnected);
    await replace(me);
    await later();
    assert.ok(!box.isConnected && !me.boxes().length, 'it is closed');
    assert.match(me.said(), /not saved: the document was replaced\. Dropped: Another paragraph mine/);
    assert.ok(!JSON.stringify(me.editor.section).includes('mine'), 'its words are not put in the new page');
  });
}

for (const id of ['h1', 'p1']) {
  test(`é is begun and an agent changes ${id === 'p1' ? 'that very text' : 'another block'}: the letter lands whole`,
    async (t) => {
      const me = await page(t), { editor } = me;
      await me.open('p1');
      const box = me.box(), end = box.value.length;
      const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
      event('compositionstart');
      box.setRangeText('´', end, end, 'end');
      event('input');
      // The step waits while the author is in the text. As they leave, it can come before the letter's last form.
      box.blur();
      const step = { prevRev: editor.rev, rev: 'agent', actor: 'agent', patch: patch(id, 'By an agent') };
      assert.ok(editor[STANDALONE_HISTORY]().receive(step), 'the step is taken');
      assert.ok(box.isConnected && box.value.endsWith('´'), 'nothing is drawn under the letter');
      assert.ok(!editor.querySelector('[data-slot=agility-canvas]').textContent.includes('By an agent'));
      box.setRangeText('é', end, end + 1, 'end');
      event('input');
      event('compositionend');
      await later();
      if (id === 'p1') {
        assert.equal(me.block('p1').text, 'By an agent', 'theirs isn’t written over unasked');
        assert.equal(box.value, 'Another paragraphé');
        box.focus();
        await me.key('Escape');
      }
      assert.equal(me.block('p1').text, 'Another paragraphé');
      assert.equal(me.block('h1').text, id === 'p1' ? 'Draft' : 'By an agent');
      assert.ok(!me.boxes().length);
      assert.doesNotMatch(me.said(), /Dropped/);
    });
}

test('é is begun, and a step is taken while the author is in the text: the focus stays with the letter', async (t) => {
  const me = await page(t), { editor } = me;
  await me.open('p1');
  const box = me.box(), end = box.value.length;
  let left = 0;
  box.addEventListener('blur', () => { left++; });
  box.dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  box.setRangeText('´', end, end, 'end');
  const step = { prevRev: editor.rev, rev: 'agent', actor: 'agent', patch: patch('h1', 'By an agent') };
  assert.ok(editor[STANDALONE_HISTORY]().receive(step), 'the step is taken');
  assert.equal(left, 0, 'a browser would cut the letter short');
  box.setRangeText('é', end, end + 1, 'end');
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
  box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  await later();
  assert.ok(doc.activeElement === box && box.isConnected);
  assert.deepEqual(me.caret(), ['p1', 'Another paragraphé', end + 1, end + 1]);
  await me.key('Escape');
  assert.deepEqual(me.texts(), ['By an agent', 'Another paragraphé']);
});

test('a text is open, an agent changes another block, and Undo: the caret is back in the text', async (t) => {
  const me = await page(t), box = await me.refused('p1');
  await me.agent(patch('h1', 'By an agent'));
  box.focus();
  me.undo();
  await quiet();
  assert.deepEqual(me.texts(), ['By an agent', 'Theirs'], 'the author’s own words are what is taken back');
  assert.deepEqual(me.caret(), ['p1', 'Theirs', 6, 6]);
  await me.type('!');
  await me.key('Escape');
  assert.deepEqual(me.texts(), ['By an agent', 'Theirs!']);
});

test('an agent’s step comes right as Undo is taken, before the caret is back: it still finds the text', async (t) => {
  const me = await page(t), { editor } = me;
  // On Agility's own page the page is locked by then, and the step waits. An editor alone has nothing that locks it.
  const alone = /** @type {any} */ (doc.createElement('bp-agility'));
  doc.body.append(alone);
  Object.assign(alone, { rev: '1', section: editor.section });
  let steps = 0;
  alone.addEventListener('bp-agility:ops', (/** @type {any} */ ev) => {
    if (!ev.detail.history) return;
    const step = { prevRev: alone.rev, rev: 'agent', actor: 'agent', patch: patch('h1', 'By an agent') };
    if (alone[STANDALONE_HISTORY]().receive(step)) steps++;
  }, { capture: true });
  alone.focusBlock('p1');
  await me.key('Enter');
  await me.type('!');
  alone.undo();
  await quiet();
  assert.equal(steps, 1, 'the step came in between');
  assert.deepEqual(me.caret(), ['p1', 'Another paragraph', 17, 17]);
  await me.type('?');
  await me.key('Escape');
  assert.deepEqual(alone.section.blocks.map((/** @type {any} */ { text }) => text),
    ['By an agent', 'Another paragraph?']);
});
