// What an author writes in "Edit paragraph" never goes away without a word, also when Apply isn't pressed
// (docs/TEXT-OWNER.md, rule 3): on Agility's own page and in an app.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountViewport } from '../src/chrome/viewport-mount.js';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, ONE = 'Draft', TWO = 'Another paragraph', MORE = `${TWO} and more`;
const FORM = '[aria-label="Edit paragraph"][role=group]';
const PANELS = [{ id: 'binding', mount({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} }, { id: 'viewport', mount({ editor }) {
  mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') });
} }];
const PLACES = { 'Agility’s own page': (/** @type {any} */ t) => own(t, PANELS), 'an app': WAYS['an app'] };

/** @param {any} root */
const tools = (root) => {
  const form = () => root.querySelector(FORM), box = () => form()?.querySelector('textarea');
  const press = async (/** @type {string} */ label) => {
    root.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
    await quiet();
  };
  const type = async (/** @type {any} */ input, /** @type {string} */ value) => {
    input.value = value;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const choose = async (/** @type {string} */ slot, /** @type {string} */ value) => {
    const part = root.querySelector(`ui-segmented-control[aria-label="${slot}"]`);
    // As BarkUI does: the value is there unless the page says no.
    const was = part.value, event = new view.CustomEvent('valuechange', { detail: { value }, cancelable: true });
    if (part.dispatchEvent(event)) part.value = value;
    await quiet();
    return { was, stopped: event.defaultPrevented };
  };
  const said = () => [...root.querySelectorAll('[data-slot=agility-said-line] [role=status]')]
    .map((line) => line.textContent).filter(Boolean).join(' ');
  const open = () => !!form();
  return { form, open, box, press, type, choose, said, note: () => form().lastChild.textContent };
};

/** The form is open on the last paragraph. @param {any} t @param {(t: any) => Promise<any>} mount */
async function opened(t, mount) {
  const page = await mount(t), { editor } = page, at = tools(doc);
  editor.select(['p1']);
  await quiet();
  await at.press('Edit paragraph');
  assert.equal(doc.activeElement, at.box());
  const steps = () => editor.canUndo?.() ?? !doc.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled');
  const words = () => editor.section.blocks.map((/** @type {any} */ block) => block.text
    ?? block.content.blocks[0].content.map((/** @type {any} */ run) => run.text).join(''));
  const text = (/** @type {string} */ id) => editor.querySelector(`[data-block-id=${id}] p`).textContent;
  return { ...page, ...at, words, steps, text, chosen: () => doc.activeElement?.getAttribute('data-block-id') };
}

for (const [place, mount] of Object.entries(PLACES)) {
  const cases = (/** @type {string} */ name, /** @type {(page: any) => Promise<void>} */ run) =>
    test(`${name}, ${place}`, async (t) => run(await opened(t, mount)));

  cases('another block is chosen: the words are in the page, as one step', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.focusBlock('h1');
    await quiet();
    assert.deepEqual([a.words(), a.open(), editor.selected, a.chosen()], [[ONE, MORE], false, ['h1'], 'h1']);
    editor.undo();
    await quiet();
    assert.deepEqual([a.words(), a.steps()], [[ONE, TWO], false]);
    editor.redo();
    await quiet();
    assert.deepEqual(a.words(), [ONE, MORE]);
    await a.settle();
  });

  cases('italics alone are kept too', async ({ editor, ...a }) => {
    a.box().setSelectionRange(0, 7);
    await a.press('Italic');
    editor.select([]);
    await quiet();
    assert.equal(editor.querySelector('[data-block-id=p1] em')?.textContent, 'Another');
    assert.equal(a.open(), false);
    await a.settle();
  });

  cases('a form nothing is written in closes without a step', async ({ editor, ...a }) => {
    editor.focusBlock('h1');
    await quiet();
    assert.deepEqual([a.open(), a.steps(), a.warns()], [false, false, false]);
    editor.focusBlock('p1');
    await a.press('Edit paragraph');
    await a.press('Apply paragraph');
    assert.deepEqual([a.open(), a.steps(), a.chosen()], [false, false, 'p1']);
  });

  cases('Compact and a width: the words are applied, and then the view changes', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    assert.equal((await a.choose('Screen size', 'compact')).stopped, false);
    assert.deepEqual([a.words(), a.open(), editor.frame], [[ONE, MORE], false, 'compact']);
    await a.press('Edit paragraph');
    await a.type(a.box(), 'Third');
    await a.choose('Preview width', '1280');
    assert.deepEqual([a.words(), a.open(), editor.frame], [[ONE, 'Third'], false, 'wide']);
    await a.settle();
  });

  cases('Compact, a width and Undo with an empty form: nothing happens, and the page says why', async (page) => {
    const { editor, ...a } = page;
    await a.type(a.box(), '');
    for (const act of [() => a.choose('Screen size', 'compact'), () => a.choose('Preview width', '375'),
      async () => { editor.undo(); await quiet(); }]) {
      /** @type {HTMLElement} */ (doc.activeElement).blur();
      await act();
      assert.deepEqual([editor.frame, a.box().value, doc.activeElement === a.box()], ['wide', '', true]);
      assert.match(a.said(), /Another paragraph.* isn’t applied: Enter paragraph text/);
      assert.match(a.note(), /Enter paragraph text/);
      await a.type(a.box(), '');
      assert.deepEqual([/applied/.test(a.said()), a.note()], [false, ''], 'until the author writes on');
    }
    for (const control of ['Screen size', 'Preview width']) {
      const { value } = doc.querySelector(`ui-segmented-control[aria-label="${control}"]`);
      assert.ok(!['compact', '375'].includes(value), `${control} shows the view there is`);
    }
  });

  cases('Undo takes back the words in the form, not the step before', async ({ editor, ...a }) => {
    await a.press('Cancel paragraph');
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Earlier' } }, 'Earlier');
    await quiet();
    await a.press('Edit paragraph');
    await a.type(a.box(), MORE);
    // By key, from the block itself.
    editor.focusBlock('p1');
    await a.key('z', { ctrlKey: true });
    assert.deepEqual([a.words(), a.open()], [['Earlier', TWO], false]);
    editor.redo();
    await quiet();
    assert.deepEqual(a.words(), ['Earlier', MORE]);
    await a.settle();
  });

  cases('the canvas is drawn again: the same form goes on, with its words and the caret', async (page) => {
    const { editor, ...a } = page, box = a.box();
    await a.type(box, MORE);
    box.setSelectionRange(3, 5);
    for (const draw of [() => { editor.frame = 'compact'; },
      () => editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Else' } }, 'Else')]) {
      draw();
      await quiet();
      assert.ok(a.box() === box && doc.activeElement === box, 'the same box, and the author in it');
      assert.deepEqual([box.value, box.selectionStart, box.selectionEnd, a.text('p1')], [MORE, 3, 5, MORE]);
      assert.equal(a.warns(), true);
    }
    await a.press('Apply paragraph');
    assert.deepEqual(a.words(), ['Else', MORE]);
    await a.settle();
  });

  cases('Escape belongs to a letter that is being composed', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    for (const props of [{ isComposing: true }, { keyCode: 229 }]) await a.key('Escape', props);
    assert.equal(a.box()?.value, MORE);
    a.box().dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
    editor.undo();
    await quiet();
    assert.deepEqual([a.words(), a.box().value], [[ONE, TWO], MORE]);
    assert.match(a.note(), /Finish the letter/);
    // Another block takes the focus, and that finishes the letter.
    const box = a.box();
    editor.select(['h1']);
    await quiet();
    assert.ok(a.box() === box);
    await a.type(box, `${MORE}é`);
    box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
    await new Promise((done) => { setTimeout(done, 5); });
    assert.deepEqual([a.words(), a.open(), editor.selected], [[ONE, `${MORE}é`], false, ['h1']]);
    await a.settle();
  });

  cases('words that can’t be applied stay, and the page says which and why', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.readOnly = true;
    editor.select(['h1']);
    await quiet();
    assert.deepEqual([a.words(), a.box().value, editor.selected, a.warns()], [[ONE, TWO], MORE, ['h1'], true]);
    assert.match(a.said(), /Another paragraph.*can’t be edited now.*still here/);
    editor.readOnly = false;
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Else' } }, 'Else');
    await quiet();
    assert.equal(a.box().value, MORE);
    // Edit paragraph on the other one, once more: this one goes in first.
    await a.press('Edit paragraph');
    assert.deepEqual([a.words(), a.box().value], [['Else', MORE], 'Else']);
    await a.press('Cancel paragraph');
    await a.settle();
  });

  cases('a step that is refused, and an app that hasn’t answered', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.accept = () => new Promise(() => {});
    a.box().setSelectionRange(2, 2);
    await a.key('Enter', { ctrlKey: true });
    assert.deepEqual([a.box().value, a.box().selectionStart, a.text('p1')], [MORE, 2, MORE]);
    assert.ok(doc.activeElement === a.box());
    assert.match(a.note(), /refused.*still here/);
    editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Slow' } }, 'Slow');
    editor.select(['h1']);
    await quiet();
    assert.deepEqual([a.box().value, a.words()], [MORE, [ONE, TWO]]);
    editor.accept = null;
  });

  cases('an address that isn’t used is not dropped', async ({ editor, ...a }) => {
    const link = a.form().querySelector('input');
    await a.type(a.box(), MORE);
    await a.type(link, 'https://example.org/story');
    await a.press('Apply paragraph');
    assert.match(a.note(), /Apply link/);
    editor.select(['h1']);
    await quiet();
    assert.deepEqual([link.isConnected, link.value, a.words()], [true, 'https://example.org/story', [ONE, TWO]]);
    editor.select(['p1']);
    a.box().setSelectionRange(0, 7);
    await a.press('Apply link');
    editor.select(['h1']);
    await quiet();
    assert.equal(editor.querySelector('[data-block-id=p1] a')?.textContent, 'Another');
    assert.deepEqual([a.words(), a.open()], [[ONE, MORE], false]);
    assert.doesNotMatch(a.said(), /applied/);
    await a.settle();
  });

  cases('the block is deleted: Undo brings it back with the words', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.deleteBlock();
    await quiet();
    assert.deepEqual(a.words(), [ONE]);
    editor.undo();
    await quiet();
    assert.deepEqual(a.words(), [ONE, MORE]);
    await a.settle();
  });

  cases('the paragraph is changed or taken away by something else', async ({ editor, ...a }) => {
    const change = (/** @type {string} */ text) => editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'It');
    change('Theirs');
    await quiet();
    assert.equal(a.box().value, 'Theirs', 'nothing of the author’s was there');
    await a.type(a.box(), 'Mine');
    change('Theirs again');
    await quiet();
    assert.equal(a.box().value, 'Mine');
    assert.match(a.note(), /has changed.*in its place/);
    editor.apply({ op: 'remove-block', id: 'p1' }, 'Gone');
    await quiet();
    assert.equal(a.open(), false);
    assert.match(a.said(), /Not applied: “Mine”\. The paragraph is gone/);
    await a.settle();
  });

  cases('Edit paragraph pressed twice, and Enter on the block, go back to the one form', async ({ editor, ...a }) => {
    const box = a.box();
    await a.type(box, MORE);
    editor.focusBlock('p1');
    await a.press('Edit paragraph');
    assert.ok(doc.activeElement === box);
    editor.focusBlock('p1');
    await a.key('Enter');
    assert.ok(doc.activeElement === box);
    assert.equal(doc.querySelectorAll(`${FORM}, [data-slot=agility-text]`).length, 1);
    await a.key('Escape');
    assert.deepEqual([a.open(), a.words(), a.text('p1'), a.chosen()], [false, [ONE, TWO], TWO, 'p1']);
  });

  cases('another page is put in: the form isn’t put into it', async ({ editor, ...a }) => {
    await a.type(a.box(), MORE);
    editor.section = editor.section;
    await quiet();
    assert.deepEqual([a.open(), a.text('p1')], [false, TWO]);
    editor.select(['p1']);
    await quiet();
    await a.press('Edit paragraph');
    assert.equal(a.box().value, TWO);
    await a.key('Escape');
  });
}

test('two editors: each keeps its own form', async (t) => {
  const host = doc.createElement('main');
  doc.body.replaceChildren(host);
  const { section } = (await own(t)).editor;
  doc.body.append(host);
  const [a, b] = [0, 1].map(() => {
    const root = doc.createElement('div'), editor = /** @type {any} */ (doc.createElement('bp-agility'));
    root.append(editor);
    host.append(root);
    editor.section = structuredClone(section);
    mountBindingPanel(editor, root);
    editor.select(['p1']);
    return { editor, ...tools(root) };
  });
  for (const each of [a, b]) await each.press('Edit paragraph');
  await a.type(a.box(), 'A');
  await b.type(b.box(), 'B');
  a.editor.frame = 'compact';
  a.editor.select(['h1']);
  await quiet();
  assert.deepEqual([a.open(), b.box().value], [false, 'B']);
  b.editor.undo();
  b.editor.redo();
  assert.match(JSON.stringify([a.editor.section.blocks[1], b.editor.section.blocks[1]]), /"A".*"B"/);
});
