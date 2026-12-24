// A text that was refused stays open with the author's words, and they are nowhere else. "Edit paragraph" on that
// paragraph goes to the text, and no form is drawn over it. And all that can wait for the end of one press at once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, TEXT = '[data-slot=agility-text]', FORM = '[aria-label="Edit paragraph"][role=group]';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const BINDING = { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} };
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }, BINDING];
const PLACES = { 'Agility’s own page': (/** @type {any} */ t) => own(t, PANELS), 'an app': WAYS['an app'] };

/** @param {any} me */
function tools(me) {
  const { editor } = me, canvas = editor.querySelector('[data-slot=agility-canvas]');
  const change = async (/** @type {any} */ op) => { assert.ok(editor.apply(op, 'Changed')); await quiet(); };
  return { ...me, canvas, change,
    form: () => doc.querySelector(FORM), text: () => canvas.querySelector(`[data-block-id=p1] ${TEXT}`),
    block: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ at) => at.id === id),
    said: () => [...doc.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' '),
    async press(/** @type {string} */ label) {
      /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
      await quiet();
    },
    async write(/** @type {any} */ box, /** @type {string} */ value) {
      box.focus();
      box.value = value;
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    /** " mine" is written in p1, somebody else changes it, and the author leaves it. */
    async refused() {
      await me.open('p1');
      await me.type(' mine');
      await change({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } });
      me.box().blur();
      await later();
      await me.settle();
      assert.match(this.text().title, /not saved: somebody else changed this text/);
      assert.ok(doc.activeElement !== this.text());
    } };
}
/** @param {any} me @param {any} box it was open before */
function stays(me, box) {
  assert.ok(!me.form(), 'no form is drawn over it');
  assert.ok(box.isConnected && me.text() === box, 'the same text is open');
  assert.equal(box.value, 'Another paragraph mine');
}

for (const [where, way] of Object.entries(PLACES)) {
  test(`${where}: “Edit paragraph” on a paragraph with a refused text goes to the text`, async (t) => {
    const me = tools(await way(t));
    await me.refused();
    const box = me.text();
    me.editor.select(['p1']);
    await quiet();
    await me.press('Edit paragraph');
    stays(me, box);
    assert.ok(doc.activeElement === box, 'the caret is in it');
    await me.type('!');
    await me.key('Escape');
    await me.settle();
    assert.equal(me.block('p1').text, 'Another paragraph mine!');
    // Finished, the way is free.
    await me.press('Edit paragraph');
    assert.equal(me.form().querySelector('textarea').value, 'Another paragraph mine!');
  });

  test(`${where}: “Edit paragraph” once somebody else has formatted the paragraph goes to the text too`, async (t) => {
    const me = tools(await way(t));
    await me.refused();
    await me.change({ op: 'paragraph-content', id: 'p1',
      set: { content: portableParagraph([{ text: 'Theirs, ' }, { text: 'formatted', italic: true }]) } });
    const box = me.text();
    assert.equal(box?.value, 'Another paragraph mine', 'it is open still');
    me.editor.select(['p1']);
    await quiet();
    await me.press('Edit paragraph');
    stays(me, box);
    assert.ok(doc.activeElement === box);
  });

  for (const [how, go] of /** @type {[string, (me: any, node: any) => Promise<any>][]} */ ([
    ['Enter', (me) => me.key('Enter')], ['F2', (me) => me.key('F2')],
    ['a double click', async (_, node) => {
      node.dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await quiet();
    }]])) {
    test(`${where}: ${how} on a paragraph with a refused text opens nothing over it`, async (t) => {
      const me = tools(await way(t));
      await me.refused();
      const box = me.text(), node = me.canvas.querySelector('[data-block-id=p1]');
      me.editor.focusBlock('p1');
      await quiet();
      await go(me, node);
      stays(me, box);
    });
  }
}

test('the form of another paragraph with the same field shows its words there, but never over the text', async (t) => {
  const me = tools(await own(t, PANELS, /** @type {any} */ ({ fields: [{ name: 'intro', title: 'Intro',
    type: 'string' }], values: { intro: 'From a field' } })));
  await me.change({ op: 'insert-after', afterId: 'p1', block: { type: 'paragraph', id: 'p2', text: 'Third' } });
  await me.change({ op: 'set-block-binding', id: 'p2', field: 'intro', mode: 'text' });
  await me.settle();
  await me.refused();
  await me.change({ op: 'set-block-binding', id: 'p1', field: 'intro', mode: 'text' });
  await later();
  assert.equal(me.text()?.value, 'Another paragraph mine', 'the text is open still');
  me.editor.select(['p2']);
  await quiet();
  await me.press('Edit paragraph');
  await me.write(me.form().querySelector('textarea'), 'Written in the form');
  assert.equal(me.text()?.value, 'Another paragraph mine');
});

test('a panel field for the same paragraph: the open text stays, and is told', async (t) => {
  const me = tools(await own(t, PANELS));
  await me.refused();
  const box = me.text();
  me.editor.select(['p1']);
  await quiet();
  const field = /** @type {any} */ (doc.querySelector('[data-slot=agility-block-inspector] textarea[name=text]'));
  await me.write(field, 'From the panel');
  field.blur();
  await later();
  assert.equal(me.block('p1').text, 'From the panel');
  stays(me, box);
  assert.match(me.said(), /Somebody else changed this text/);
});

/** What waits for the end of one press: the words of a form, a refused text, words in the panel and an agent's step. */
for (const on of ['h1', 'p1']) for (const meets of [false, true]) {
  test(`all at once, with a press on ${on === 'h1' ? 'another block' : 'the refused text’s block'}, and the agent changes ${
    meets ? 'the form’s paragraph' : 'another one'}: each has a place`, async (t) => {
    /** @type {any} */ let live;
    Object.assign(view, { EventSource: class {
      constructor() { live = this; this.open = true; }
      tell(/** @type {any} */ change) { if (this.open) this.onmessage?.({ data: JSON.stringify(change) }); }
      close() { this.open = false; }
    } });
    const { getComputedStyle } = view;
    t.after(() => { Reflect.deleteProperty(view, 'EventSource'); view.getComputedStyle = getComputedStyle; });
    const me = tools(await own(t, PANELS, /** @type {any} */ ({ watch: true }))), { canvas } = me;
    await me.change({ op: 'insert-after', afterId: 'p1', block: { type: 'paragraph', id: 'p2', text: 'Third' } });
    await me.change({ op: 'insert-after', afterId: 'p2', block: { type: 'paragraph', id: 'p3', text: 'Fourth' } });
    await me.settle();
    await me.refused();
    me.editor.select(['p2']);
    await quiet();
    await me.press('Edit paragraph');
    await me.write(me.form().querySelector('textarea'), 'In the form');
    const field = doc.querySelector('[data-slot=agility-block-inspector] textarea[name=text]');
    await me.write(field, 'In the panel');
    const id = meets ? 'p2' : 'p3', set = { text: 'By an agent' }, prevRev = me.version();
    me.elsewhere((/** @type {any} */ { section }) => {
      Object.assign(section.blocks.find((/** @type {any} */ at) => at.id === id), set);
    });
    const change = { prevRev, rev: me.version(), actor: 'agent', start: false, patch: { op: 'patch-block', id, set } };
    draw(view, canvas);
    const hand = mouse(view, quiet), node = canvas.querySelector(`[data-block-id=${on}]`).firstElementChild;
    const at = placeOf(canvas, on, 2), under = structuredClone(me.block(on));
    await hand.down(node, at, { buttons: 1 });
    await later();
    live.tell(change);
    await later();
    await hand.up(node.isConnected ? node : canvas, at);
    await later(60);
    await me.settle();
    await later();
    await me.settle();
    const boxes = [...doc.querySelectorAll('textarea')].filter((each) => !each.closest('[hidden]'))
      .map((each) => /** @type {any} */ (each).value);
    assert.ok(boxes.includes('Another paragraph mine'), 'the refused text is open');
    /** What can be seen, in the bar and beside the text. */
    const seen = () => [...doc.querySelectorAll('[role=status], [role=alert], [data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden], [data-slot=agility-said-aloud]')).map((each) => each.textContent);
    assert.ok(seen().some((each) => /^Another paragraph not saved: somebody else changed this text/.test(each)));
    // Both are the author's words for the same paragraph. The form's go in first, as formatted text, which the panel's
    // field can't take: its words stay out, and the bar names them (docs/FAULTS.md, row 38).
    assert.match(JSON.stringify(me.block('p2')), /In the form/);
    assert.doesNotMatch(JSON.stringify(me.block('p2')), /In the panel/);
    const lost = '“Third” changed, so words you hadn’t applied there are gone: In the panel';
    assert.ok(seen().includes(lost), seen().join(' | '));
    assert.deepEqual(me.block(on), under, 'the block that was pressed is as it was');
    // The author's words were sent first, so the agent's are in the newer version, and nobody's are written over.
    assert.ok(JSON.stringify(me.stored().blocks).includes('By an agent'));
    assert.ok(seen().some((each) => /This page changed somewhere else/.test(each)));
    assert.ok(me.warns(), 'leaving asks');
    // A press on the refused text goes back into it, so the first Undo finishes that text and takes it back.
    if (on === 'p1') {
      me.undo();
      await quiet();
      assert.ok(seen().includes(lost), 'the words are still named');
      assert.deepEqual(me.block('p1'), under);
      assert.match(JSON.stringify(me.block('p2')), /In the form/);
    }
    me.undo();
    await quiet();
    assert.equal(me.block('p2').text, 'Third', 'one Undo takes the form’s words back');
    me.editor.select(['p2']);
    await quiet();
    assert.equal(field.value, 'In the panel', 'and the panel’s are in the field again');
  });
}
