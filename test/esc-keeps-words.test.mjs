// Escape never costs an author a written word, and Cancel in "Edit paragraph" can be undone (docs/TEXT-OWNER.md, rule
// 3). The texts on the canvas have theirs in ways-out.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, NEW = 'New words';
const FORM = '[aria-label="Edit paragraph"][role=group]', PANEL = '[data-slot=agility-block-inspector]';
const BINDING = { id: 'binding', mount({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} };
const seen = (/** @type {string} */ part) => /** @type {any[]} */ ([...doc.querySelectorAll(part)])
  .filter((each) => !each.closest('[hidden]'));
const type = async (/** @type {any} */ at, /** @type {string} */ value) => {
  at.focus();
  at.value = value;
  at.dispatchEvent(new view.Event('input', { bubbles: true }));
  await quiet();
};
const press = async (/** @type {string} */ label) => {
  const [slot] = seen(`ui-button[aria-label="${label}"] [data-slot=button]`);
  slot.focus();
  slot.click();
  await quiet();
};
const said = () => seen('[data-slot=agility-said-line] [role=status]').map((line) => line.textContent).join(' ');
const at = () => doc.activeElement?.getAttribute('data-block-id');
/** Whether there is a step to take back. @param {any} me */
const steps = ({ editor }) => editor.canUndo?.()
  ?? !doc.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled');
/** The page as it is, and as a string. @param {any} editor */
const page = (editor) => JSON.stringify([editor.section, editor.values], (_, each) => each?.constructor === Object
  ? Object.fromEntries(Object.entries(each).sort()) : each);

for (const [place, mount] of Object.entries({ 'Agility’s own page': (/** @type {any} */ t) => own(t, [BINDING]),
  'an app': WAYS['an app'] })) {
  /** The form is open on p1. @param {string} name @param {(me: any, box: any, form: any) => Promise<void>} run */
  const form = (name, run) => test(`Edit paragraph, ${name}, ${place}`, async (t) => {
    const me = await mount(t);
    me.editor.focusBlock('p1');
    await quiet();
    await press('Edit paragraph');
    await run(me, doc.querySelector(`${FORM} textarea`), () => doc.querySelector(FORM));
    await me.settle();
  });
  const undo = async (/** @type {any} */ me) => { me.editor.undo(); await quiet(); };

  form('Escape puts the words in the page, as one step', async (me, box, open) => {
    const was = page(me.editor);
    await type(box, NEW);
    await me.key('Escape');
    assert.ok(!open());
    assert.match(page(me.editor), /New words/);
    assert.deepEqual([at(), me.editor.selected], ['p1', ['p1']]);
    await undo(me);
    assert.equal(page(me.editor), was);
    assert.equal(steps(me), false);
  });

  form('Escape with nothing written, or the text emptied, only closes', async (me, box, open) => {
    const was = page(me.editor);
    await me.key('Escape');
    assert.deepEqual([!open(), at()], [true, 'p1']);
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), ' ');
    await me.key('Escape');
    assert.deepEqual([!open(), page(me.editor) === was, steps(me), at()], [true, true, false, 'p1']);
  });

  form('Escape keeps what can’t go in, and says why', async (me, box, open) => {
    const link = open().querySelector('input');
    await type(link, 'https://example.org/new');
    await me.key('Escape');
    assert.match(open()?.lastChild.textContent, /Press Apply link/);
    assert.equal(link.value, 'https://example.org/new');
    await type(link, '');
    await type(box, NEW);
    me.editor.readOnly = true;
    await me.key('Escape');
    assert.match(open()?.lastChild.textContent, /can’t be edited now/);
    assert.equal(box.value, NEW);
    me.editor.readOnly = false;
    await quiet();
  });

  form('Escape belongs to a letter that is being composed', async (me, box, open) => {
    const was = page(me.editor);
    await type(box, NEW);
    for (const props of [{ isComposing: true }, { keyCode: 229 }]) await me.key('Escape', props);
    assert.deepEqual([open()?.contains(box), box.value, page(me.editor) === was], [true, NEW, true]);
  });

  form('Cancel leaves the page as it was, and one Undo brings the words', async (me, box, open) => {
    const was = page(me.editor);
    await type(box, NEW);
    await press('Cancel paragraph');
    assert.deepEqual([!open(), page(me.editor) === was, steps(me)], [true, true, true]);
    assert.deepEqual([me.waiting(), me.warns(), at()], [0, false, 'p1'], 'nothing is sent');
    await undo(me);
    assert.match(page(me.editor), /New words/);
    me.editor.redo();
    await quiet();
    assert.equal(page(me.editor), was);
  });

  form('Cancel leaves Redo as it was, and the steps stand in their order', async (me) => {
    const redo = async () => { me.editor.redo(); await quiet(); };
    const first = page(me.editor);
    await press('Cancel paragraph');
    me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Else' } }, 'Else');
    await quiet();
    const second = page(me.editor);
    await undo(me);
    assert.equal(page(me.editor), first);
    me.editor.focusBlock('p1');
    await press('Edit paragraph');
    await type(doc.querySelector(`${FORM} textarea`), NEW);
    await press('Cancel paragraph');
    for (let i = 0; i < 2; i++) {
      await redo();
      assert.equal(page(me.editor), second, 'what was undone before comes back');
      await undo(me);
      assert.equal(page(me.editor), first);
      await undo(me);
      assert.match(page(me.editor), /New words/, 'then the cancelled words');
      assert.equal(steps(me), false);
      await redo();
      assert.equal(page(me.editor), first);
    }
  });

  form('Cancel with nothing written is no step', async (me, box, open) => {
    await press('Cancel paragraph');
    assert.deepEqual([!open(), steps(me)], [true, false]);
  });

  form('Cancel on a page that is locked names the words', async (me, box, open) => {
    await type(box, NEW);
    me.editor.readOnly = true;
    await press('Cancel paragraph');
    assert.ok(!open());
    assert.match(said(), /You pressed Cancel.*New words/);
    me.editor.readOnly = false;
    await quiet();
  });

  form('filled from a field: Escape puts the words there, and Undo brings what Cancel dropped', async (me) => {
    for (const [name, value] of [['Field name', 'summary'], ['Field title', 'Summary']])
      await type(doc.querySelector(`input[aria-label="${name}"]`), value);
    await press('Add field and fill this block');
    const was = page(me.editor);
    for (const [how, out] of /** @type {[string, () => Promise<void>][]} */ ([
      ['Escape', () => me.key('Escape')], ['Cancel', () => press('Cancel paragraph')]])) {
      await press('Edit paragraph');
      await type(doc.querySelector(`${FORM} textarea`), NEW);
      await out();
      assert.equal(page(me.editor) === was, how === 'Cancel', how);
      await undo(me);
      assert.equal(JSON.stringify(me.editor.values).includes(NEW), how === 'Cancel', how);
      if (how === 'Cancel') await undo(me);
    }
  });
}

const question = (/** @type {string} */ id, /** @type {string} */ prompt) => ({ id, type: 'text', prompt });
const BLOCKS = /** @type {any[]} */ ([{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp' },
  { id: 'ta', type: 'heading', level: 2, heading: 'Hours', anchor: 'hours' },
  { id: 'p1', type: 'paragraph', text: 'It stands here.' }, { id: 'q1', type: 'quote', text: 'Said' },
  { id: 'li', type: 'list', ordered: true, start: 1, items: ['Oil', 'Wick'] },
  { id: 'go', type: 'action', label: 'Read on', href: 'https://example.org/' },
  { id: 'pic', type: 'figure', src: '/a.png', alt: 'A shape', caption: 'Dusk' },
  { id: 'emb', type: 'figure', src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'Inside' },
  { id: 'fo', type: 'form', title: 'Ask', submitLabel: 'Send',
    questions: [question('a', 'Name'), question('b', 'Town')] }]);
const section = () => ({ type: 'section', id: 's1', blocks: structuredClone(BLOCKS), layout: { mode: 'place',
  article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(BLOCKS.map(({ id }, i) =>
    [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } });

/** The field that holds `value`, or is called `name`, in the panel of block `id`. @param {any} t */
async function field(t, id, name) {
  const me = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }], /** @type {any} */ (
    { section: section() }));
  me.editor.focusBlock(id);
  await quiet();
  const find = (/** @type {string} */ what) => seen(`${PANEL} :is(input, textarea)`)
    .find((each) => each.name === what || each.value === what);
  return { ...me, find, box: find(name), was: page(me.editor), block: () => JSON.stringify(
    me.editor.section.blocks.find((/** @type {any} */ each) => each.id === id)) };
}

test('a field that was added back stays listed until its own step is undone, whatever is cancelled after it',
  async (t) => {
    const all = section();
    all.blocks[2].binding = { field: 'intro' };
    all.blocks[3] = { id: 'q1', type: 'paragraph', text: 'Another one' };
    const me = await own(t, [BINDING], /** @type {any} */ ({ section: all, fields: [] }));
    const listed = () => me.editor.fields.some((/** @type {any} */ each) => each.name === 'intro');
    const go = async (/** @type {'undo' | 'redo'} */ side) => { me[side](); await quiet(); return listed(); };
    const cancel = async (/** @type {string} */ words) => {
      me.editor.focusBlock('q1');
      await quiet();
      await press('Edit paragraph');
      await type(doc.querySelector(`${FORM} textarea`), words);
      await press('Cancel paragraph');
    };
    me.editor.focusBlock('p1');
    await quiet();
    assert.equal(listed(), false);
    await press('Add field “intro” back');
    assert.equal(listed(), true);
    await cancel(NEW);
    assert.equal(await go('undo'), true, 'only the cancelled words came');
    assert.match(page(me.editor), /New words/);
    assert.equal(await go('undo'), false, 'its own step');
    assert.deepEqual([await go('redo'), await go('redo')], [true, true]);
    // The same with its step in Redo when the words are cancelled.
    assert.deepEqual([await go('undo'), await go('undo')], [true, false]);
    await cancel('Other words');
    assert.equal(listed(), false);
    assert.equal(await go('redo'), true, 'Redo still has it');
    assert.equal(await go('undo'), false);
    assert.equal(await go('undo'), false, 'the cancelled words');
    assert.match(page(me.editor), /Other words/);
    assert.equal(await go('redo'), false);
    assert.equal(await go('redo'), true);
    await me.settle();
  });

/** The form is open on p1, which is filled from the field `seo.title`. @param {any} t @param {object} [marks] */
async function filled(t, marks) {
  const all = section();
  all.blocks[2].binding = { field: 'seo.title', mode: 'text' };
  const me = await own(t, [BINDING], /** @type {any} */ ({ section: all, values: { seo: { title: 'A' } },
    fields: [{ name: 'seo.title', title: 'Title', type: 'text', ...marks }] }));
  me.editor.focusBlock('p1');
  await quiet();
  await press('Edit paragraph');
  await type(doc.querySelector(`${FORM} textarea`), NEW);
  return me;
}

test('a field that can’t be changed: Escape keeps the words in the form, and Cancel names them', async (t) => {
  const me = await filled(t, { readOnly: true });
  await me.key('Escape');
  assert.equal(/** @type {any} */ (doc.querySelector(`${FORM} textarea`))?.value, NEW);
  assert.match(doc.querySelector(FORM).lastChild.textContent, /can’t be changed\. Press Cancel paragraph\./);
  await press('Cancel paragraph');
  assert.equal(doc.querySelector(FORM), null);
  assert.match(said(), /You pressed Cancel.*New words/);
  assert.deepEqual([steps(me), me.editor.values], [false, { seo: { title: 'A' } }]);
});

test('Undo of a Cancel changes the field alone: what the app has put beside it since stays', async (t) => {
  const me = await filled(t);
  await press('Cancel paragraph');
  me.editor.values = { seo: { title: 'A', description: 'From the app' } };
  me.undo();
  await quiet();
  assert.deepEqual(me.editor.values, { seo: { title: NEW, description: 'From the app' } });
  me.redo();
  await quiet();
  assert.deepEqual(me.editor.values, { seo: { title: 'A', description: 'From the app' } });
  await me.settle();
});

const WEB = 'https://example.org/new';
for (const [id, name, value, want = value] of [['h1', 'heading', NEW], ['h1', 'anchor', 'opening'], ['p1', 'text', NEW],
  ['q1', 'quote', NEW], ['li', 'Wick', NEW], ['go', 'label', NEW], ['go', 'href', WEB],
  ['go', 'href', 'example.org/new', WEB], ['pic', 'alt', NEW], ['pic', 'caption', NEW], ['pic', 'src', WEB],
  ['fo', 'Ask', NEW], ['fo', 'Town', NEW]]) {
  test(`${id}, ${name}: Escape in the panel puts “${value}” in the page once, and goes to the block`, async (t) => {
    const me = await field(t, id, name);
    await type(me.box, value);
    await me.key('Escape');
    assert.ok(me.block().includes(want));
    assert.deepEqual([at(), me.editor.selected], [id, [id]]);
    assert.equal(steps(me), true);
    me.undo();
    await quiet();
    assert.deepEqual([page(me.editor) === me.was, steps(me)], [true, false], 'one step');
    await me.settle();
  });
}

test('Escape with nothing written in the panel is no step', async (t) => {
  const me = await field(t, 'go', 'label');
  me.box.focus();
  await me.key('Escape');
  assert.deepEqual([page(me.editor) === me.was, steps(me), at()], [true, false, 'go']);
});

test('what can’t go in stays in its field, marked, and so do the words beside it', async (t) => {
  const me = await field(t, 'go', 'label');
  await type(me.box, NEW);
  await type(me.find('href'), 'javascript:no');
  await me.key('Escape');
  assert.deepEqual([me.box.value, me.find('href').value, at(), me.warns()], [NEW, 'javascript:no', 'go', true]);
  assert.ok(me.find('href').hasAttribute('data-invalid'));
  await type(me.find('href'), '');
  await me.key('Escape');
  assert.equal(me.find('href').value, 'https://example.org/', 'emptied, it gets back what it had');
  assert.ok(me.block().includes(NEW), 'and nothing holds the other words back');
  await me.settle();
});

for (const [id, name] of [['h1', 'heading'], ['fo', 'Town'], ['li', 'list-start']]) {
  test(`${id}, ${name}: a field that needs words gets its own back when it is emptied`, async (t) => {
    const me = await field(t, id, name), { value } = me.box;
    await type(me.box, '');
    await me.key('Escape');
    assert.deepEqual([me.find(name)?.value, page(me.editor) === me.was, me.warns(), at()], [value, true, false, id]);
  });
}

test('a heading that has a link target: why Undo waits never leads to losing it', async (t) => {
  const me = await field(t, 'ta', 'anchor');
  me.editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Else' } }, 'Else');
  await me.settle();
  const was = page(me.editor);
  await type(me.box, 'two words');
  // The caret is still in the field, which isn't marked before it is left.
  me.undo();
  await quiet();
  assert.deepEqual([page(me.editor) === was, me.box.value], [true, 'two words'], 'nothing is undone');
  assert.match(said(), /^Undo waits\. .*Write what stood there to give it up\.$/);
  me.box.blur(); // as a press on Undo does
  me.undo();
  await quiet();
  assert.deepEqual([page(me.editor) === was, me.box.value], [true, 'two words']);
  assert.match(said(), /^Undo waits\. Your edit to Link target on .*Correct it, or write “hours” again\.$/);
  await type(me.box, 'hours');
  await me.key('Escape');
  assert.deepEqual([page(me.editor) === was, me.warns()], [true, false], 'as it was');
});

test('Escape in the panel belongs to a letter that is being composed', async (t) => {
  const me = await field(t, 'h1', 'heading');
  me.box.dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  await type(me.box, NEW);
  for (const props of [{ isComposing: true }, { keyCode: 229 }, {}]) await me.key('Escape', props);
  assert.deepEqual([me.box.value, doc.activeElement === me.box, page(me.editor) === me.was], [NEW, true, true]);
  me.box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  await me.key('Escape');
  assert.ok(me.block().includes(NEW));
  await me.settle();
});

test('a web address for a picture that is in the page: Escape puts it in, or keeps it', async (t) => {
  const me = await field(t, 'emb', 'src');
  await press('Use a web address');
  await me.key('Escape');
  assert.equal(page(me.editor), me.was, 'nothing written: it closes');
  await press('Use a web address');
  await type(me.find('src'), 'javascript:no');
  await me.key('Escape');
  assert.deepEqual([me.find('src').value, page(me.editor) === me.was], ['javascript:no', true]);
  await type(me.find('src'), WEB);
  await me.key('Escape');
  assert.ok(me.block().includes(WEB));
  await me.settle();
});
