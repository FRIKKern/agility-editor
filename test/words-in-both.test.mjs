import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';
const doc = view.document;
const PANELS = [{ id: 'block-inspector', mount: (ctx) => mountBlockInspector(ctx) }, { id: 'binding',
  mount({ editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
for (const first of ['form', 'panel']) for (const how of ['press', 'choose']) test(`${first} first, ${how}`, async (t) => {
  const me = await own(t, PANELS), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  editor.focusBlock('p1');
  await quiet();
  const set = async (box, value) => { box.focus(); box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true })); await quiet(); };
  const form = () => editor.querySelector('[aria-label="Edit paragraph"][role=group]');
  const field = () => [...doc.querySelectorAll('[data-slot=agility-block-inspector] [name=text]')]
    .find((input) => !input.closest('[hidden]'));
  doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  await quiet();
  const steps = [() => set(form().querySelector('textarea'), 'Form words'), () => set(field(), 'Panel words')];
  if (first === 'panel') steps.reverse();
  for (const step of steps) await step();
  const show = (what) => t.diagnostic(`${what}: ${JSON.stringify(editor.section.blocks.map((b) => b.text
    ?? b.content.blocks[0].content.map((r) => r.text).join('')))} form=${form()?.querySelector('textarea').value}`
    + ` note=${form()?.lastChild.textContent} said=${[...doc.querySelectorAll('[role=status], [role=alert]')]
      .map((n) => n.textContent).filter(Boolean).join(' / ')}`);
  show('written');
  if (how === 'press') canvas.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
  editor.focusBlock('h1');
  await quiet();
  show('chosen');
  canvas.dispatchEvent(new view.Event('pointerup', { bubbles: true }));
  await new Promise((done) => { setTimeout(done, 5); });
  await quiet();
  show('over');
  for (let i = 0; i < 2; i++) { editor.undo(); await quiet(); show('undo'); }
  await me.settle();
});

import { STANDALONE_HISTORY } from '../src/history/stack.js';
// Somebody else's step comes in the middle of the press, with words in the form.
for (const id of ['h1', 'p1']) test(`a step from elsewhere on ${id} during the press`, async (t) => {
  const me = await own(t, PANELS), { editor } = me, canvas = editor.querySelector('[data-slot=agility-canvas]');
  editor.focusBlock('p1');
  doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  await quiet();
  const form = () => editor.querySelector('[aria-label="Edit paragraph"][role=group]');
  const box = form().querySelector('textarea');
  box.value = 'Form words';
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
  const show = (what) => t.diagnostic(`${what}: ${JSON.stringify(editor.section.blocks.map((b) => b.text
    ?? b.content.blocks[0].content.map((r) => r.text).join('')))} form=${form()?.querySelector('textarea').value}`
    + ` note=${form()?.lastChild.textContent} said=${[...doc.querySelectorAll('[role=status], [role=alert]')]
      .map((n) => n.textContent).filter(Boolean).join(' / ')} asks=${me.warns()}`);
  canvas.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
  editor.focusBlock('h1');
  await quiet();
  const took = editor[STANDALONE_HISTORY]().receive({ prevRev: editor.rev, rev: `${editor.rev}9`, actor: 'helper',
    patch: { op: 'patch-block', id, set: { text: 'From elsewhere' } } });
  await quiet();
  show(`step taken ${took}`);
  canvas.dispatchEvent(new view.Event('pointerup', { bubbles: true }));
  await new Promise((done) => { setTimeout(done, 5); });
  await quiet();
  show('over');
  t.diagnostic(`a save waits: ${me.waiting()}`);
  canvas.replaceChildren();
});
