import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { ownPage } from '../test-support/own-page.mjs';

for (const [tool, count, gap, removed] of [
  ['mouse', 2, 100, 1], ['pen', 1, 100, 1], ['touch', 1, 100, 1],
  ['mouse', 1, 900, 2], ['touch', 1, 900, 2], ['keyboard', 0, 100, 2],
]) test(`Delete block by ${tool}, ${gap} ms apart, removes ${removed}`, async t => {
  const p = await ownPage(t, createM1Page()), { editor, document } = p;
  editor.focusBlock('h1');
  const button = document.querySelector('[aria-label="Delete block"] [data-slot=button]');
  const ids = () => editor.section.blocks.map(b => b.id);
  const before = editor.section;
  function press(timeStamp, detail) {
    if (!detail) return button.click();
    const event = type => new document.defaultView.MouseEvent(type, { bubbles: true, detail });
    button.dispatchEvent(Object.assign(event('pointerdown'), { pointerType: tool }));
    const click = event('click');
    Object.defineProperty(click, 'timeStamp', { value: timeStamp });
    button.dispatchEvent(click);
  }
  press(1000, count ? 1 : 0);
  deepEqual(ids(), ['p1', 'img', 'a1']);
  press(1000 + gap, count);
  deepEqual(ids(), ['h1', 'p1', 'img', 'a1'].slice(removed));
  editor.undo();
  if (removed === 1) deepEqual(editor.section, before);
  else deepEqual(ids(), ['p1', 'img', 'a1']);
});

test('Delete held, then pressed again', async t => {
  const p = await ownPage(t, createM1Page());
  p.editor.focusBlock('h1');
  await p.key('Delete');
  await p.key('Delete', { repeat: true });
  deepEqual(p.editor.selected, ['p1']);
  await p.key('Delete');
  deepEqual(p.editor.selected, ['img']);
});

for (const repeat of [false, true]) test(`Space drops once, repeat=${repeat}`, async t => {
  const p = await ownPage(t, createM1Page());
  p.editor.focusBlock('h1');
  await p.key(' ');
  await p.key('ArrowRight');
  await p.key(' ');
  if (repeat) await p.key(' ', { repeat: true });
  await p.key('ArrowDown');
  await p.key('Enter');
  deepEqual(p.editor.section.layout.frames.wide.places.h1.area, [1, 3, 4, 13]);
  deepEqual(p.editor.selected, ['p1']);
  equal(p.at().localName, 'textarea');
  equal(p.at().dispatchEvent(new p.document.defaultView.KeyboardEvent('keydown',
    { key: ' ', repeat: true, bubbles: true, cancelable: true })), true);
});

test('Escape puts back a lift after repeated arrows', async t => {
  const p = await ownPage(t, createM1Page());
  p.editor.focusBlock('h1');
  await p.key(' ');
  await p.key('ArrowRight');
  await p.key('ArrowRight', { repeat: true });
  const col = () => p.editor.section.layout.frames.wide.places.h1.area[1];
  equal(col(), 4);
  await p.key('Escape');
  equal(col(), 2);
});

for (const inside of [false, true]) test(`Undo with Load open: ${inside}`, async t => {
  const p = await ownPage(t);
  p.s.theirs('Elsewhere');
  await p.write('p1', ' mine');
  await p.s.settle();
  await p.press(p.byId('load-newer'));
  match(p.question(), /Copy my edit/);
  const cancel = [...p.document.querySelectorAll('ui-dialog')].find(d => d.open).querySelector('button');
  cancel.focus();
  equal(p.at(), cancel);
  if (inside) await p.key('z', { ctrlKey: true });
  equal(p.words()[1], 'Another paragraph mine');
  equal(p.byId('copy-edit').hidden, false);
  await p.say('');
  await p.key('z', { ctrlKey: true });
  equal(p.words()[1], 'Another paragraph');
  equal(p.byId('copy-edit').hidden, true);
});
