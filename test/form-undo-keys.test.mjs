// A key on a button in Edit paragraph takes the same step as the bar, including what happens to unfinished words.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountBarKeys } from '../src/chrome/bar-keys.js';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

const doc = view.document;
const keys = [
  { key: 'z', ctrlKey: true }, { key: 'z', metaKey: true }, { key: 'Z', metaKey: true, shiftKey: true },
  { key: 'y', ctrlKey: true },
];
const names = ['Italic', 'Apply link', 'Apply paragraph', 'Cancel paragraph'];

/** @param {string} contract @param {string} side @param {string} words */
async function open(contract, side, words) {
  const editor = /** @type {any} */ (doc.createElement('bp-agility')), panel = doc.createElement('aside');
  doc.body.replaceChildren(editor, panel);
  editor.contract = contract;
  let rev = 1;
  if (contract === '0.2') editor.accept = async () => ({ rev: String(++rev), field_revs: {} });
  editor.section = pageWith({ id: 'b', type: 'paragraph', text: 'Old' });
  mountBindingPanel(editor, panel);
  editor.select(['b']);
  const button = (/** @type {string} */ name) =>
    /** @type {HTMLElement} */ (doc.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`));
  if (side) {
    ok(editor.apply({ op: 'patch-block', id: 'b', set: { text: 'New' } }, 'Changed words'));
    await quiet();
    if (side === 'Redo') { editor.undo(); await quiet(); }
    equal(editor.section.blocks[1].text, side === 'Redo' ? 'Old' : 'New');
    ok(!button(side).hasAttribute('data-disabled'));
  }
  button('Edit paragraph').click();
  await quiet();
  const form = /** @type {HTMLElement} */ (editor.querySelector('[role=group][aria-label="Edit paragraph"]'));
  const box = form.querySelector('textarea');
  ok(box && doc.activeElement === box);
  if (words) {
    box.value = words;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  }
  const focus = (/** @type {HTMLElement} */ at) => {
    at.tabIndex = 0;
    at.focus();
    ok(doc.activeElement === at);
  };
  const state = () => ({
    block: editor.section.blocks[1], open: form.isConnected && box.value, redo: editor.redoTitle(),
    said: [...doc.querySelectorAll('[data-slot=agility-said-line] > div')].filter(el => !el.closest('[hidden]'))
      .map(el => el.firstElementChild?.textContent).filter(Boolean),
    focus: doc.activeElement === box ? 'words' : doc.activeElement?.getAttribute('data-block-id'),
  });
  return { editor, button, form, box, focus, state };
}

/** @param {object} init */
async function press(init) {
  const event = new view.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  doc.activeElement.dispatchEvent(event);
  await quiet();
  return event.defaultPrevented;
}

for (const contract of ['0.1', '0.2']) {
  for (const [i, key] of keys.entries()) for (const words of ['', 'Unfinished']) {
    const side = i < 2 ? 'Undo' : 'Redo', name = names[i];
    test(`${contract}: ${side} on ${name}, ${words || 'unchanged'}, does what the bar does`, async () => {
      const bar = await open(contract, side, words);
      bar.focus(bar.button(name));
      bar.button(side).click();
      await quiet();
      const expected = bar.state();
      equal(expected.focus, words && contract === '0.2' ? 'words' : 'b');
      const p = await open(contract, side, words);
      p.focus(p.button(name));
      const taken = await press(key);
      deepEqual(p.state(), expected);
      ok(taken);
    });
  }

  test(`${contract}: an unavailable step leaves the form and its words alone, and a lock is explained`, async () => {
    const p = await open(contract, '', 'Unfinished'), at = p.button('Italic');
    p.focus(at);
    for (const locked of [false, true]) {
      p.editor.readOnly = locked;
      await quiet();
      for (const key of keys) {
        ok(await press(key));
        equal(p.state().open, 'Unfinished');
        equal(p.state().block.text, 'Old');
        deepEqual(p.state().said, locked ? ['This page can’t be edited now.'] : []);
        ok(doc.activeElement === at);
      }
    }
  });

  test(`${contract}: both boxes own their keys, and no other key on a button gets out`, async () => {
    const p = await open(contract, 'Undo', 'Unfinished'), link = p.form.querySelector('input');
    ok(link);
    let out = 0;
    p.editor.addEventListener('keydown', () => out++);
    for (const box of [p.box, link]) {
      p.focus(box);
      for (const key of keys) equal(await press(key), false);
    }
    p.focus(p.button('Apply link'));
    for (const key of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }, { key: 'Delete' }])
      equal(await press({ key: 'z', ctrlKey: true, ...key }), false);
    equal(out, 0);
    equal(p.state().open, 'Unfinished');
    equal(p.state().block.text, 'New');
  });
}

for (const contract of ['0.1', '0.2']) for (const name of names) {
  test(`${contract}: without a bar, the keys on ${name} are the app's own`, async () => {
    const p = await open(contract, 'Undo', ''), at = p.button(name);
    p.editor.querySelector('[data-slot=agility-bar]').remove();
    for (const key of keys) {
      p.focus(at);
      equal(await press(key), false);
      equal(p.state().block.text, 'New');
    }
    mountBarKeys(p.form, p.editor);
    p.focus(at);
    ok(await press(keys[0]));
    equal(p.state().block.text, 'Old');
    equal(p.state().open, false);
    equal(p.state().redo, 'Redo Changed words');
  });
}
