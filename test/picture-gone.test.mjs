// The palette can use a deleted Image's id again before its file has opened.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { mount } from '../src/chrome/palette-mount.js';
import { applyRemoveBlock } from '../src/ops/remove-block.js';
import { own, view } from '../test-support/held-saves.mjs';
import { file } from '../test-support/new-picture.mjs';

const doc = view.document;

async function reading(t, watch = false) {
  const p = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }, { id: 'palette', mount }], { watch });
  const { editor } = p;
  const add = async () => {
    doc.querySelector('[data-slot=agility-block-popover]').dispatchEvent(
      new view.CustomEvent('openchange', { detail: { value: true } }));
    doc.querySelector('[data-template-id=image] [data-slot=button]').click();
    await p.settle();
    const [id] = editor.selected, block = editor.section.blocks.find((b) => b.id === id);
    equal(block.type, 'figure');
    ok(!block.src);
    return id;
  };
  const id = await add(), before = structuredClone(editor.section);
  const started = Promise.withResolvers(), ready = Promise.withResolvers(), { Image } = view;
  view.Image = class extends view.EventTarget {
    naturalWidth = 30; naturalHeight = 40;
    decode() { started.resolve(); return ready.promise; }
  };
  t.after(() => { ready.resolve(); view.Image = Image; });
  const input = doc.querySelector('[data-block-type=figure] input[type=file]');
  const field = doc.querySelector('ui-field:has([name=src])');
  const note = () => [...field.querySelectorAll('[role=status], [role=alert]')]
    .filter((part) => !part.hidden).map((part) => part.textContent).join('');
  let chosen = false;
  input.addEventListener('click', () => { chosen = true; });
  field.querySelector('[aria-label="Choose image…"] [data-slot=button]').click();
  ok(chosen);
  Object.defineProperty(input, 'files', { configurable: true, value: [file('sea.png')] });
  input.dispatchEvent(new view.Event('change', { bubbles: true }));
  await started.promise;
  ok(note().includes('sea.png'), note());
  equal(p.warns(), true);
  const open = async () => { ready.resolve(); await p.settle(); };
  const remove = async () => {
    editor.focusBlock(id);
    await p.key('Delete');
    await p.settle();
    ok(!editor.section.blocks.some((b) => b.id === id));
  };
  return { ...p, id, before, add, open, remove, note };
}

test('Delete, then another Image with the same id: the old photo never goes in', async (t) => {
  const p = await reading(t);
  await p.remove();
  equal(await p.add(), p.id);
  const empty = structuredClone(p.editor.section), said = p.note();
  await p.open();
  deepEqual(p.editor.section, empty);
  deepEqual(p.stored(), empty);
  deepEqual([said, p.note(), p.warns()], ['', '', false]);
  ok(p.undo());
  await p.settle();
  ok(!p.editor.section.blocks.some((b) => b.id === p.id), 'no extra step for the old file');
});

test('Delete while reading: the first Undo brings the empty Image back', async (t) => {
  const p = await reading(t);
  await p.remove();
  ok(p.undo());
  await p.settle();
  deepEqual(p.editor.section, p.before);
  await p.open();
  deepEqual(p.stored(), p.before);
  deepEqual([p.note(), p.warns()], ['', false]);
});

test('somebody else deletes the Image while another block is chosen: leaving is free at once', async (t) => {
  let live;
  view.EventSource = class {
    constructor() { live = this; }
    close() {}
  };
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const p = await reading(t, true), prevRev = p.version(), patch = { op: 'remove-block', id: p.id };
  p.editor.focusBlock('h1');
  p.elsewhere((page) => { page.section = applyRemoveBlock(page.section, patch, true).section; });
  live.onmessage({ data: JSON.stringify({ prevRev, rev: p.version(), actor: 'agent', start: false, patch }) });
  await p.settle();
  ok(!p.editor.section.blocks.some((b) => b.id === p.id));
  equal(p.warns(), false);
  equal(await p.add(), p.id);
  const empty = structuredClone(p.editor.section);
  await p.open();
  deepEqual(p.stored(), empty);
  equal(p.note(), '');
});

test('one step removes the Image and inserts a different one with its id', async (t) => {
  const p = await reading(t);
  const block = { type: 'figure', id: p.id, caption: 'Hills' };
  ok(p.editor.apply([{ op: 'remove-block', id: p.id }, { op: 'insert-after', afterId: 'p1', block }]));
  await p.settle();
  const next = structuredClone(p.editor.section);
  deepEqual(next.blocks.at(-1), block);
  await p.open();
  deepEqual(p.stored(), next);
  deepEqual([p.note(), p.warns()], ['', false]);
});
