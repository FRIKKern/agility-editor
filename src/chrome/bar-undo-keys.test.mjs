import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { endsBy } from '../canvas/end-text.js';
import { createChromeBar } from './bar.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function fixture() {
  const { window } = new JSDOM(`<main>
    <div id="canvas" tabindex="0"></div><ui-button><button data-slot="button">Apply</button></ui-button>
    <ui-input><input aria-label="Title" data-slot="input"></ui-input>
    <ui-textarea aria-label="Words"><textarea data-slot="textarea"></textarea></ui-textarea>
    <bp-paper-editor></bp-paper-editor><div id="shadow"></div>
  </main>`);
  const { document } = window;
  const calls = [];
  const bar = createChromeBar(document, {
    frame: 'wide', onFrame() {}, onUndo: () => calls.push('undo'), onRedo: () => calls.push('redo'),
    undoKeysTarget: document,
  });
  document.querySelector('main').prepend(bar.bar);
  const press = (/** @type {Element} */ target, /** @type {KeyboardEventInit} */ key) => {
    const event = new window.KeyboardEvent('keydown', { cancelable: true, bubbles: true, composed: true, ...key });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { calls, document, press, undo: bar.undoSlot };
}

test('undo and redo work from the toolbar and an inspector button', () => {
  const { calls, document, press, undo } = fixture();
  const apply = document.querySelector('button');
  equal(press(undo, { key: 'z', metaKey: true }), true);
  equal(press(undo, { key: 'Z', metaKey: true, shiftKey: true }), true);
  equal(press(apply, { key: 'z', ctrlKey: true }), true);
  equal(press(apply, { key: 'y', ctrlKey: true }), true);
  deepEqual(calls, ['undo', 'redo', 'undo', 'redo']);
});

test('text editors and unrelated or already handled shortcuts keep their own key handling', () => {
  const { calls, document, press, undo } = fixture();
  const canvas = document.querySelector('#canvas');
  canvas.addEventListener('keydown', (event) => event.preventDefault());
  equal(press(canvas, { key: 'z', metaKey: true }), true);
  const shadow = document.querySelector('#shadow').attachShadow({ mode: 'open' });
  shadow.append(document.querySelector('ui-input').cloneNode(true));
  for (const target of [...document.querySelectorAll('input, textarea, bp-paper-editor'),
    shadow.querySelector('input')]) {
    equal(press(target, { key: 'z', metaKey: true }), false);
    equal(press(target, { key: 'y', ctrlKey: true }), false);
  }
  equal(press(undo, { key: 'z' }), false);
  equal(press(undo, { key: 'z', metaKey: true, altKey: true }), false);
  equal(press(undo, { key: 'z', metaKey: true, isComposing: true }), false);
  equal(press(undo, { key: 'Y', ctrlKey: true, shiftKey: true }), false);
  deepEqual(calls, []);
});

test('the toolbar consumes shortcut repeats without requesting more history steps', () => {
  const { calls, press, undo } = fixture();
  equal(press(undo, { key: 'z', metaKey: true }), true);
  equal(press(undo, { key: 'z', metaKey: true, repeat: true }), true);
  equal(press(undo, { key: 'Z', metaKey: true, shiftKey: true, repeat: true }), true);
  equal(press(undo, { key: 'y', ctrlKey: true, repeat: true }), true);
  deepEqual(calls, ['undo']);
});

test('the input method keeps undo and redo keys even before the first input', () => {
  const { calls, document, press } = fixture();
  const box = document.querySelector('textarea');
  endsBy(box, () => true);
  box.focus();
  for (const options of [{ isComposing: true }, { keyCode: 229, isComposing: false }]) {
    equal(press(box, { key: 'z', metaKey: true, ...options }), false);
    equal(press(box, { key: 'y', ctrlKey: true, ...options }), false);
    deepEqual(calls, []);
  }
  equal(press(box, { key: 'z', metaKey: true }), true);
  equal(press(box, { key: 'y', ctrlKey: true }), true);
  deepEqual(calls, ['undo', 'redo']);
});
