// Escape in "+ Block" on Agility's own page: an author who was writing has the caret back at the same place in the same
// text, and what they had written is stored as it always is when they leave a text. Else focus is on the button.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from '../src/chrome/palette-mount.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

/** @param {import('node:test').TestContext} t */
async function page(t) {
  const p = await ownPage(t), { document: doc, editor } = p, view = doc.defaultView;
  const menu = mount(/** @type {any} */ ({ doc, editor, nav: doc.querySelector('nav') })), { popover, trigger } = menu;
  const tell = (/** @type {object} */ detail) => popover.dispatchEvent(new view.CustomEvent('openchange', { detail }));
  /** Presses + Block with the mouse, as the browser and UI SDK's popover do it. */
  const open = async (button = trigger) => {
    const down = new view.MouseEvent('pointerdown', { bubbles: true });
    button.dispatchEvent(Object.assign(down, { pointerType: 'mouse' }));
    p.at().blur?.();
    button.focus();
    await settled();
    popover.open = true;
    tell({ value: true, reason: 'trigger-press' });
    /** @type {HTMLElement | null} */ (menu.panel.querySelector('input'))?.focus();
    await settled();
  };
  const shut = async (reason = 'escape-key') => {
    tell({ value: false, reason });
    popover.open = false;
    trigger.focus();
    await settled();
  };
  const caret = () => [p.at().closest('[data-block-id]')?.dataset.blockId, p.at().localName, p.at().selectionStart,
    p.at().selectionEnd];
  return { ...p, menu, trigger, open, shut, caret, view };
}

test('Escape gives the caret back at the same place, and writing goes on there', async (t) => {
  const p = await page(t);
  await p.write('p1', ' New words.', '');
  const box = p.at(), { value } = box;
  box.setSelectionRange(4, 7);
  await p.open();
  equal(p.at().type, 'search');
  equal(p.words()[1], value, 'the words are in the page, as when any text is left');
  await p.shut();
  deepEqual(p.caret(), ['p1', 'textarea', 4, 7]);
  equal(p.at().value, value);
  await p.type('!');
  await p.key('Escape');
  await p.s.settle();
  deepEqual([p.stored()[1], p.asks()], [`${value}!`, false]);
});

test('going there and back stores nothing by itself', async (t) => {
  const p = await page(t), before = p.editor.section, asked = p.s.asked.length;
  p.editor.focusBlock('p1');
  await p.key('Enter');
  p.at().setSelectionRange(2, 2);
  for (let i = 0; i < 2; i++) {
    await p.open();
    await p.shut();
    deepEqual(p.caret(), ['p1', 'textarea', 2, 2]);
  }
  await p.key('Escape');
  deepEqual([p.editor.section, p.s.asked.length], [before, asked]);
});

test('spaces the page does not keep move nothing', async (t) => {
  const p = await page(t);
  p.editor.focusBlock('p1');
  await p.key('Enter');
  const box = p.at(), { value } = box;
  box.value = `  ${value}  `;
  box.dispatchEvent(new p.view.Event('input', { bubbles: true }));
  box.setSelectionRange(5, 5);
  await p.open();
  await p.shut();
  deepEqual([p.at().value, ...p.caret()], [value, 'p1', 'textarea', 3, 3]);
});

test('focus goes to the button when nobody was writing, or when the text is no longer the one it was', async (t) => {
  const p = await page(t);
  p.editor.focusBlock('p1');
  await p.open();
  await p.shut();
  equal(p.at(), p.trigger, 'a block was chosen, and no text was open');
  await p.key('Enter');
  p.editor.focusBlock('p1');
  await p.key('Enter');
  await p.open();
  p.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Changed elsewhere.' } }, 'Edit');
  await settled();
  await p.shut();
  equal(p.at(), p.trigger);
  equal(p.document.querySelector('[data-slot=agility-text]'), null, 'and no text is left open');
  equal(p.words()[1], 'Changed elsewhere.');
});

test('a new line that has no block yet has nothing to go back to: focus goes to the button', async (t) => {
  const p = await page(t);
  p.editor.focusBlock('p1');
  await p.key('Enter');
  await p.key('Enter');
  equal('draft' in p.at().dataset, true);
  await p.open();
  await p.shut();
  equal(p.at(), p.trigger);
});

test('a press outside leaves focus where that press put it', async (t) => {
  const p = await page(t);
  p.editor.focusBlock('p1');
  await p.key('Enter');
  await p.open();
  await p.shut('outside-press');
  equal(p.at(), p.trigger, 'the caret is not taken back');
});

test('+ Block in the panel gives the caret back too, and gets focus itself when it can’t', async (t) => {
  const p = await page(t), other = p.document.createElement('button');
  p.document.body.append(other);
  t.after(() => other.remove());
  p.menu.triggers.push(other);
  p.editor.focusBlock('p1');
  await p.key('Enter');
  p.at().setSelectionRange(3, 3);
  other.setAttribute('aria-expanded', 'true');
  await p.open(other);
  await p.shut();
  deepEqual(p.caret(), ['p1', 'textarea', 3, 3]);
});
