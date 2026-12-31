// "Edit paragraph" is open with the author's words in it, and an agent changes the same paragraph. However the form is
// applied after that, the bar says that the change was replaced, and one Undo brings it back (docs/TEXT-OWNER.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { mountViewport } from '../src/chrome/viewport-mount.js';
import { endForm } from '../src/canvas/open-form.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view, WAYS as PLACES } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const ONE = 'Draft', TWO = 'Another paragraph', THEIRS = 'Theirs', MINE = 'Mine';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'binding', mount({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} }, { id: 'viewport', mount({ editor }) {
  mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') });
} }];

/** The form is open on the last paragraph, with the author's words in it. @param {import('node:test').TestContext} t */
async function page(t, mine = MINE) {
  /** @type {any} */ let live;
  /** @type {any[]} */ const changes = [];
  Object.assign(view, { EventSource: class {
    constructor(/** @type {string} */ url) {
      live = this;
      const after = Number(new URL(url, 'https://example.org').searchParams.get('after'));
      setTimeout(() => { for (const each of changes) if (Number(each.rev) > after) this.tell(each); });
    }
    tell(/** @type {any} */ change) { if (!this.shut) this.onmessage?.({ data: JSON.stringify(change) }); }
    close() { this.shut = true; }
  } });
  const { getComputedStyle } = view;
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); view.getComputedStyle = getComputedStyle; });
  const me = await own(t, PANELS, { watch: true }), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const box = () => canvas.querySelector(`${FORM} textarea`);
  const press = async (/** @type {string} */ label) => {
    doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
    await quiet();
  };
  const write = async (/** @type {string} */ words) => {
    box().focus();
    box().value = words;
    box().dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const open = async () => { editor.select(['p1']); await quiet(); await press('Edit paragraph'); };
  await open();
  if (mine) await write(mine);
  return { ...me, canvas, hand: mouse(view, quiet), form: box, press, write, open,
    /** An agent stores a change, and the author's page hears of it while focus is nowhere. */
    async agent(/** @type {string} */ id, /** @type {string} */ text) {
      /** @type {any} */ (doc.activeElement)?.blur();
      const prevRev = me.version();
      me.elsewhere((page) => {
        Object.assign(page.section.blocks.find((/** @type {any} */ each) => each.id === id), { text });
      });
      const change = { prevRev, rev: me.version(), actor: 'agent', start: false,
        patch: { op: 'patch-block', id, set: { text } } };
      changes.push(change);
      live.tell(change);
      await later();
    },
    async view(/** @type {string} */ slot, /** @type {string} */ value) {
      const part = doc.querySelector(`ui-segmented-control[aria-label="${slot}"]`);
      // As BarkUI does: the value is there unless the page says no.
      if (part.dispatchEvent(new view.CustomEvent('valuechange', { detail: { value }, cancelable: true }))) {
        part.value = value;
      }
      await quiet();
    },
    words: () => editor.section.blocks.map((/** @type {any} */ block) => block.text
      ?? block.content.blocks[0].content.map((/** @type {any} */ run) => run.text).join('')),
    /** What the bar shows now. */
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
    /** What a screen reader is given now, once for each time it is said. */
    heard: () => [...editor.querySelectorAll('[data-slot=agility-said-aloud] p')].map((each) => each.textContent)
      .filter((words) => words === REPLACED).length,
  };
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** Each way to go on. @type {Record<string, (me: Me) => Promise<unknown>>} */
const WAYS = {
  Compact: (me) => me.view('Screen size', 'compact'),
  'a preview width': (me) => me.view('Preview width', '375'),
  // The Email and Terminal buttons ask this before they show anything (surface-switch.js).
  'the email preview': async (me) => { assert.ok(endForm(me.editor)); },
  'a click on another text': async (me) => {
    const at = placeOf(me.canvas, 'h1', 2), pressed = me.canvas.querySelector('[data-block-id=h1]').firstElementChild;
    await me.hand.down(pressed, at);
    await later();
    await me.hand.up(pressed.isConnected ? pressed : me.canvas, at);
    await later();
    assert.equal(doc.activeElement?.closest('[data-block-id]')?.getAttribute('data-block-id'), 'h1');
  },
  'a letter after the note, and Apply': async (me) => {
    await me.write(`${MINE}.`);
    assert.equal(me.form().closest(FORM).lastElementChild.textContent, '', 'the note is gone');
    await me.press('Apply paragraph');
  },
};
for (const [how, go] of Object.entries(WAYS)) {
  test(`the form replaces somebody else's change, ${how}: the bar says so, and one Undo brings it back`, async (t) => {
    const me = await page(t);
    await me.agent('p1', THEIRS);
    assert.match(me.form().closest(FORM).lastElementChild.textContent, /has changed/);
    assert.equal(me.editor.section.blocks[1].text, THEIRS, 'the change is in the page');
    await go(me);
    const mine = me.words()[1];
    assert.match(mine, /^Mine/);
    await later(100);
    assert.equal(me.shown(), REPLACED);
    assert.equal(me.heard(), 1);
    await me.settle();
    assert.equal(me.shown(), REPLACED, 'also when it is saved');
    /** @type {any} */ (doc.activeElement)?.blur();
    me.editor.undo();
    await quiet();
    assert.deepEqual(me.words(), [ONE, THEIRS]);
    assert.doesNotMatch(me.shown(), /replaced/, 'it is over');
    me.editor.redo();
    await quiet();
    assert.deepEqual(me.words(), [ONE, mine]);
    await me.settle();
  });
}

for (const bar of [true, false]) {
  test(`in an app, ${bar ? 'the bar says so too' : 'and it has taken the bar away: nothing is said'}`, async (t) => {
    const me = await PLACES['an app'](t), { editor } = me, box = () => editor.querySelector(`${FORM} textarea`);
    editor.select(['p1']);
    await quiet();
    doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
    await quiet();
    box().value = MINE;
    box().dispatchEvent(new view.Event('input', { bubbles: true }));
    editor.apply({ op: 'patch-block', id: 'p1', set: { text: THEIRS } }, 'By the app');
    await quiet();
    const words = () => JSON.stringify(editor.section.blocks[1]);
    assert.match(words(), /Theirs/);
    if (!bar) editor.querySelector('[data-slot=agility-bar]').remove();
    editor.select(['h1']);
    await quiet();
    assert.match(words(), /Mine/);
    const said = [...doc.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' ');
    assert.equal(said, bar ? REPLACED : '');
    await me.settle();
    editor.undo();
    await quiet();
    assert.match(words(), /Theirs/);
    await me.settle();
  });
}

test('the next steps don’t take it away at once, and later the author’s next choice does', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const me = await page(t);
  await me.agent('p1', THEIRS);
  me.editor.select(['h1']);
  await quiet();
  me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'More' } }, 'More');
  await quiet();
  assert.deepEqual(me.words(), ['More', MINE]);
  assert.equal(me.shown(), REPLACED);
  t.mock.timers.tick(9000);
  assert.equal(me.shown(), REPLACED, 'nothing takes it away by itself');
  me.editor.select(['p1']);
  await quiet();
  assert.doesNotMatch(me.shown(), /replaced/);
  await me.settle();
});

test('it stands when the author fills a new document field with the paragraph', async (t) => {
  const me = await page(t);
  await me.agent('p1', THEIRS);
  me.editor.select(['h1']);
  await quiet();
  assert.equal(me.shown(), REPLACED);
  me.editor.select(['p1']);
  await quiet();
  for (const [label, words] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
    const input = /** @type {HTMLInputElement} */ (doc.querySelector(`input[aria-label="${label}"]`));
    input.value = words;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  await me.press('Add field and fill this block');
  assert.equal(me.editor.section.blocks[1].binding?.field, 'summary');
  assert.match(JSON.stringify(me.editor.values.summary), /Mine/);
  assert.equal(me.shown(), REPLACED, 'the words are still there');
  await me.settle();
});

test('it is seen beside a save that failed', async (t) => {
  const me = await page(t);
  await me.agent('p1', THEIRS);
  me.fail('refused');
  me.editor.select(['h1']);
  await me.settle();
  await later();
  assert.match(me.shown(), /No room/);
  assert.match(me.shown(), /replaced a change/);
  me.fail('');
});

test('nothing is said when nobody’s words were replaced', async (t) => {
  /** @type {[string, string, (me: Me) => Promise<unknown>][]} */ const cases = [
    ['a change to another block', MINE, (me) => me.agent('h1', THEIRS)],
    ['a change that came before the author wrote', '', async (me) => {
      await me.agent('p1', THEIRS);
      await me.write(MINE);
    }],
    ['the very same words', MINE, (me) => me.agent('p1', MINE)],
    ['a change that was taken back', MINE, async (me) => {
      await me.agent('p1', THEIRS);
      await me.agent('p1', TWO);
    }],
    ['Cancel', MINE, async (me) => {
      await me.agent('p1', THEIRS);
      await me.press('Cancel paragraph');
    }],
  ];
  for (const [name, mine, before] of cases) {
    await t.test(name, async (t) => {
      const me = await page(t, mine);
      await before(me);
      me.editor.select([]);
      await quiet();
      assert.equal(me.words()[1], name === 'Cancel' ? THEIRS : MINE);
      assert.doesNotMatch(me.shown(), /replaced/);
      assert.equal(me.heard(), 0);
      await me.settle();
    });
  }
});
