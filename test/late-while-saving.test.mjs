// What was asked for in a panel, or arrives from someone else, while the page is being saved: it never reaches words
// the author wrote after it. Agility's own page, with the block's fields beside the canvas.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { offerOf } from '../src/chrome/phone-offer.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { PIXEL } from '../test-support/picture-panel.mjs';

const LAST = 'Another paragraph', FIELDS = [{ name: 'place', title: 'Place', type: 'text' }];

/** What the page follows someone else's edits with. @param {any} t @param {unknown} EventSource */
function mock(t, EventSource) {
  Object.assign(view, { EventSource });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
}

/** "One" is on its way to the server, and its paragraph has the focus. @param {any} t @param {any} [also] */
async function during(t, also) {
  // As ../src/element/standalone.js mounts them.
  const page = await own(t, [{ id: 'block-inspector', mount: (ctx) => mountBlockInspector(ctx) }, { id: 'binding',
    mount({ editor: el, details, setFields, onBusy }) {
      const binding = mountBindingPanel(el, details, { onFields: setFields });
      onBusy((busy) => busy ? binding.sync() : binding.setFields(el.fields ?? []));
      return binding.load;
    } }], { fields: FIELDS, ...also });
  const doc = page.editor.ownerDocument, window = doc.defaultView;
  await page.open('h1');
  await page.key('Enter');
  await page.type('One');
  await page.key('Escape');
  assert.equal(page.waiting(), 1);
  const panel = doc.querySelector('[data-slot=agility-block-inspector]');
  const field = (/** @type {string} */ name) => [...panel.querySelectorAll(`[name=${name}]`)]
    .find((input) => !input.closest('[hidden]'));
  const fill = async (/** @type {string} */ name, /** @type {string} */ value) => {
    field(name).focus();
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('input', { bubbles: true }));
    await quiet();
  };
  const agree = async (/** @type {string[]} */ want) => {
    await page.settle();
    assert.deepEqual(page.words(), want);
    assert.deepEqual(page.stored(), page.editor.section);
    assert.deepEqual([page.unsaved(), page.warns()], [false, false]);
  };
  return { ...page, doc, window, panel, field, fill, agree };
}

test('words applied beside the canvas during a save, and then writing in the same paragraph', async (t) => {
  const { editor, fill, open, key, type, answer, words, caret, agree } = await during(t);
  await fill('text', 'Two');
  /** @type {HTMLElement} */ (view.document.activeElement).blur();
  await open(editor.selected[0]);
  await type(' and three');
  await answer();
  await type(', four');
  assert.equal(caret()[1], 'Two and three, four', 'the open text stays, with what was applied in it');
  await key('Escape');
  assert.deepEqual(words(), ['Draft', 'Two and three, four', LAST]);
  await agree(['Draft', 'Two and three, four', LAST]);
});

test('words applied beside the canvas during a save, and then writing in another paragraph', async (t) => {
  const { fill, open, key, type, answer, caret, agree } = await during(t);
  await fill('text', 'Two');
  await open('p1');
  await type('!');
  await answer();
  await type('!');
  assert.deepEqual(caret().slice(0, 2), ['p1', `${LAST}!!`]);
  await key('Escape');
  await agree(['Draft', 'Two', `${LAST}!!`]);
});

test('Delete block beside the canvas works during a save', async (t) => {
  const { panel, agree } = await during(t);
  panel.querySelector('ui-button[aria-label="Delete block"] [data-slot=button]').click();
  await agree(['Draft', LAST]);
});

test('Row beside the canvas takes numbers during a save', async (t) => {
  const { panel, field } = await during(t);
  panel.querySelector('[data-slot=agility-place-toggle] [data-slot=button]').click();
  assert.equal(field('row').readOnly, false);
});

for (const writes of [true, false]) test(`an edit from someone else while a text is open, ${writes ? 'with' : 'without'}
  words written in it`.replace(/\s+/g, ' '), async (t) => {
  /** @type {any[]} */ const streams = [];
  mock(t, class { constructor(/** @type {string} */ url) { streams.push(Object.assign(this, { url })); } close() {} });
  const { open, type, key, settle, caret, words, editor } = await during(t, { watch: true });
  await settle();
  const { rev } = editor;
  const theirs = async () => {
    streams.at(-1).onmessage({ data: JSON.stringify({ prevRev: rev, rev: `${rev}1`, actor: 'agent', start: false,
      patch: { op: 'patch-block', id: 'p1', set: { text: 'Theirs' } } }) });
    await quiet();
  };
  await open('h1');
  if (writes) await type(' mine');
  const before = streams.length;
  await theirs();
  if (writes) await type(' too');
  assert.deepEqual(caret().slice(0, 2), ['h1', writes ? 'Draft mine too' : 'Draft'], 'the open text stays');
  assert.equal(words().at(-1), LAST);
  await key('Escape');
  await new Promise((done) => { setTimeout(done, 5); });
  if (writes) return assert.equal(words()[0], 'Draft mine too');
  assert.deepEqual([streams.length, streams.at(-1).url], [before + 1, `/api/draft/events?after=${rev}`]);
  await theirs();
  assert.deepEqual([words().at(-1), editor.rev], ['Theirs', `${rev}1`], 'it comes once the text is closed');
});

test('what the page says while several saves follow each other: an error is over, and “Saved.” said, with the last',
  async (t) => {
    const { doc, editor, open, type, key, answer, fail, waiting, settle } = await during(t);
    const said = () => doc.getElementById('draft-error').textContent;
    /** @type {string[]} */ const all = [];
    const watch = new view.MutationObserver(() => all.push(said()));
    watch.observe(doc.getElementById('draft-error'), { childList: true, characterData: true, subtree: true });
    t.after(() => watch.disconnect());
    fail('500');
    await answer();
    assert.match(said(), /^Draft not saved\. Your edits are still here\./);
    fail('');
    all.length = 0;
    // The first save that works again, with two more behind it.
    for (const words of [' a', ' b', ' c']) {
      await open('p1');
      await key('End');
      await type(words);
      await key('Escape');
    }
    assert.equal(waiting(), 1);
    await answer();
    assert.equal(waiting(), 1, 'what was written meanwhile is on its way');
    assert.match(said(), /^Draft not saved/, 'not all of it is saved yet');
    assert.equal(editor.hasAttribute('draft-unsaved'), true);
    await settle();
    assert.equal(said(), 'Saved.');
    assert.deepEqual(all, ['Saved.'], 'once');
    assert.equal(editor.hasAttribute('draft-unsaved'), false);
  });

test('Check page and Publish request wait until the last save is stored', async (t) => {
  const { doc, editor, open, type, key, answer, settle } = await during(t);
  const held = () => [doc.getElementById('check').hasAttribute('disabled'), editor.readOnly];
  await open('p1');
  await type('!');
  await key('Escape');
  assert.deepEqual(held(), [true, true]);
  await answer();
  assert.deepEqual(held(), [true, true], 'the first is stored, the second not');
  await settle();
  assert.equal(editor.readOnly, false);
});

test('a field is named and made during a save, and then writing goes on', async (t) => {
  const { doc, editor, type, key, open, answer, caret, agree, reopened } = await during(t);
  for (const [name, value] of [['name', 'greeting'], ['title', 'Greeting']]) {
    const input = doc.querySelector(`#field-binding input[aria-label="Field ${name}"]`);
    assert.equal(input.disabled, false, 'it takes letters');
    input.focus();
    input.value = value;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  doc.querySelector('#field-binding ui-button[aria-label="Add field and fill this block"] [data-slot=button]').click();
  await quiet();
  const bound = () => editor.section.blocks[1].binding?.field;
  assert.equal(bound(), 'greeting');
  await open('p1');
  await type('!');
  await answer();
  await type('!');
  assert.deepEqual(caret().slice(0, 2), ['p1', `${LAST}!!`], 'the page’s fields come with each answer');
  await key('Escape');
  await agree(['Draft', 'One', `${LAST}!!`]);
  assert.deepEqual([bound(), editor.fields.map((/** @type {any} */ field) => field.name)],
    ['greeting', ['place', 'greeting']]);
  assert.deepEqual(await reopened(), ['Draft', 'One', `${LAST}!!`]);
});

test('“Saved.” isn’t said while a text is open', async (t) => {
  const { doc, open, type, key, answer, fail, warns, agree } = await during(t);
  const said = () => doc.getElementById('draft-error').textContent;
  fail('500');
  await answer();
  fail('');
  await open('p1');
  await type('!');
  await key('Enter');
  await type('More');
  await answer();
  assert.deepEqual([said(), warns()], ['', true], 'the last words are still only in the text');
  await key('Escape');
  await agree(['Draft', 'One', `${LAST}!`, 'More']);
});

test('Edit paragraph can be opened during a save, and its words stay when the answers come', async (t) => {
  const page = await during(t), { doc, answer } = page;
  doc.querySelector('#field-binding ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  const text = doc.querySelector('[data-slot=agility-canvas] [aria-label="Edit paragraph"] textarea');
  text.value = 'Two';
  text.dispatchEvent(new view.Event('input', { bubbles: true }));
  await answer();
  assert.deepEqual([text.isConnected, text.value, doc.activeElement === text], [true, 'Two', true]);
  text.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
  await page.settle();
  assert.match(JSON.stringify(page.stored().blocks[1]), /"Two"/);
  assert.deepEqual([page.stored(), page.unsaved()], [page.editor.section, false]);
});

test('Follow the wide page, in View, is taken during a save', async (t) => {
  const { sections: [section] } = initialPage(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  Object.assign(section.layout, { article: true });
  Object.assign(wide, { ref: true, places: { h1: { area: [1, 5, 2, 21] }, p1: { area: [2, 5, 3, 21] } } });
  Object.assign(compact, { pin: { by: 'owner', reason: 'The other way round' },
    places: { h1: { area: [2, 1, 3, 9] }, p1: { area: [1, 1, 2, 9] } } });
  const { editor, waiting, agree } = await during(t, { section });
  const follow = () => offerOf(editor.querySelector('[data-slot=agility-bar]')) ?? null;
  assert.equal(follow()?.disabled, false);
  follow()?.follow();
  await quiet();
  assert.deepEqual([follow(), waiting()], [null, 1], 'at once, and it goes with the next save');
  await agree(['Draft', 'One', LAST]);
});

/** Another Row, not applied. @param {Awaited<ReturnType<typeof during>>} page */
async function layout({ panel, fill }) {
  panel.querySelector('[data-slot=agility-place-toggle] [data-slot=button]').click();
  await fill('row', '7');
}
/** Ways to have words that aren't in the page yet. */
const BOXES = {
  /** @param {Awaited<ReturnType<typeof during>>} page */
  async 'Edit paragraph'({ doc }) {
    doc.querySelector('#field-binding ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
    await quiet();
    const text = doc.querySelector('[data-slot=agility-canvas] [aria-label="Edit paragraph"] textarea');
    text.value = 'Two';
    text.dispatchEvent(new view.Event('input', { bubbles: true }));
  },
  /** @param {Awaited<ReturnType<typeof during>>} page */
  'a field in Block content': ({ fill }) => fill('text', 'Two'),
  /** @param {Awaited<ReturnType<typeof during>>} page */
  'a Layout number': (page) => layout(page),
  /** @param {Awaited<ReturnType<typeof during>>} page */
  async 'a Layout number, its field left'(page) { await layout(page); page.field('row').blur(); },
  /** @param {Awaited<ReturnType<typeof during>>} page */
  async 'a text on the canvas'({ key, type }) { await key('Enter'); await type('Two'); },
};
const FIX = 'This must be fixed before the page can be published:\nA title is missing.';
for (const [name, write] of Object.entries(BOXES)) {
  test(`“Saved.” isn’t said after an error while words wait in ${name}`, async (t) => {
    const page = await during(t), { doc, editor, answer, fail, warns } = page;
    page.fail('500');
    await answer();
    fail('');
    assert.ok(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Second' } }));
    await quiet();
    await write(page);
    await answer();
    assert.deepEqual([doc.getElementById('draft-error').textContent, warns()], ['', true]);
  });

  test(`“Saved.” isn’t said above what must be fixed while words wait in ${name}`, async (t) => {
    const page = await during(t, { toFix: { text: 'A title is missing.', blocks: [] } }), { doc, answer, warns } = page;
    await write(page);
    await answer();
    assert.deepEqual([doc.getElementById('draft-error').textContent, warns()], [FIX, true]);
  });
}

test('a picture being read isn’t saved yet: leaving asks, and “Saved.” isn’t said', async (t) => {
  /** @type {(value?: unknown) => void} */ let read, begun;
  const { Image } = view, reading = new Promise((done) => { begun = done; });
  t.after(() => { view.Image = Image; });
  view.Image = /** @type {any} */ (class extends view.EventTarget {
    decode() { begun(); return new Promise((done) => { read = done; }); } });
  const { doc, editor, panel, answer, settle, fail, warns, stored } = await during(t);
  await answer();
  assert.ok(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Second' } }));
  fail('500');
  await answer();
  fail('');
  const image = { id: 'pic', type: 'image', src: 'https://example.org/a.png', alt: 'A lamp' };
  assert.ok(editor.apply({ op: 'insert-after', afterId: 'h1', block: image }));
  editor.focusBlock('pic');
  const file = panel.querySelector('input[type=file]');
  // A real picture, one pixel: a file that is none is refused before it is opened.
  Object.defineProperty(file, 'files', { value: [new view.File([PIXEL], 'a.png', { type: 'image/png' })] });
  file.dispatchEvent(new view.Event('change', { bubbles: true }));
  await reading;
  await answer();
  assert.deepEqual([doc.getElementById('draft-error').textContent, warns()], ['', true]);
  read();
  await quiet();
  await settle();
  assert.match(stored().blocks.find((/** @type {any} */ block) => block.id === 'pic').src, /^data:image\/png/);
  assert.equal(warns(), false);
});
