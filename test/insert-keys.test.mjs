import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { quiet, view } from '../test-support/held-saves.mjs';
import { add, at, doc, key, type } from '../test-support/insert-letters.mjs';

for (const trip of ['window', 'window while typing', 'Tab back', 'scroll']) {
  test('waiting on + Block: ' + trip, async t => {
    const { editor, id, yes, words } = add('heading'), button = at();
    if (trip === 'window while typing') type('Op');
    if (trip.startsWith('window')) {
      const focus = t.mock.method(doc, 'hasFocus', () => false);
      button.dispatchEvent(new view.FocusEvent('blur'));
      focus.mock.restore();
      button.dispatchEvent(new view.FocusEvent('focus'));
    } else if (trip === 'Tab back') {
      const next = doc.body.appendChild(doc.createElement('button'));
      ok(key('Tab'));
      next.focus();
      ok(key('Tab', { shiftKey: true }));
      button.focus();
    } else {
      for (const event of ['pointerdown', 'pointercancel'])
        doc.body.dispatchEvent(Object.assign(new view.Event(event, { bubbles: true }), { pointerType: 'touch' }));
    }
    if (trip === 'window while typing') type('en');
    await yes();
    deepEqual(editor.selected, [id]);
    equal(at().closest('[data-block-id]')?.dataset.blockId, id);
    equal(at().value, trip === 'window while typing' ? 'Open' : 'Write a heading');
    type('!');
    key('Escape');
    await quiet();
    equal(words(), trip === 'window while typing' ? 'Open!' : '!');
  });
}

for (const [name, keys, want] of [
  ['correction', ['O', 'p', 'n', 'Backspace', 'e', 'n'], 'Open'],
  ['extra Backspace', ['a', 'Backspace', 'Backspace', 'b'], 'b'],
  ['AltGr', ['a', ['@', { ctrlKey: true, altKey: true }], 'b'], 'a@b'],
  ['Option', ['a', ['£', { altKey: true }], 'b'], 'a£b'],
  ['dead key', [...'caf', 'Dead', ...'é au'], 'café au'],
  ['composition', ['a', null, 'b'], 'a東京b'],
]) test('leave before acceptance: ' + name, async () => {
  const { yes, words } = add('paragraph');
  for (const stroke of keys) {
    if (stroke === null) {
      at().dispatchEvent(new view.CompositionEvent('compositionstart'));
      ok(key('k', { isComposing: true }));
      at().dispatchEvent(new view.CompositionEvent('compositionend', { data: '東京' }));
    } else if (Array.isArray(stroke)) key(...stroke);
    else key(stroke);
  }
  const other = doc.body.appendChild(doc.createElement('input'));
  other.focus();
  await yes();
  equal(at(), other);
  equal(words(), want);
});

test('Space first still belongs to + Block', async () => {
  const { yes, sent } = add('paragraph');
  const free = key(' ');
  await yes();
  ok(free);
  deepEqual([at().value, at().selectionStart, at().selectionEnd], ['Write a paragraph.', 0, 18]);
  equal(sent.length, 1);
});

test('removing the editor frees the outside button and silences a late refusal', async () => {
  const { editor, gate, note } = add('quote');
  type('Old');
  const button = at();
  editor.remove();
  equal(at(), button);
  const free = key('x');
  gate.reject(new Error('Offline'));
  await quiet();
  deepEqual([free, note(), editor.querySelector('[role=alert]') === null], [true, '', true]);
});

test('leave without typing: choose the heading and reopen it on Redo', async () => {
  const { editor, yes, before, id } = add('heading');
  const field = doc.body.appendChild(doc.createElement('input'));
  field.focus();
  await yes();
  equal(at(), field);
  const chosen = editor.selected;
  ok(editor.undo());
  await quiet();
  deepEqual(editor.section, before);
  editor.focusBlock('p1');
  key('Enter');
  equal(at().value, 'Another paragraph');
  ok(editor.redo());
  await quiet();
  deepEqual([chosen, editor.selected, at().value], [[id], [id], 'Write a heading']);
  key('Escape');
  await quiet();
});

for (const how of ['base key', 'unfinished composition', '229']) test('warn about: ' + how, async () => {
  const { yes, note } = add('paragraph');
  type('caf');
  if (how === 'base key') { ok(key('Dead')); ok(key('e')); }
  if (how === 'unfinished composition') at().dispatchEvent(new view.CompositionEvent('compositionstart'));
  if (how === '229') ok(key('x', { keyCode: 229 }));
  await yes();
  equal(at().value, 'caf');
  match(note(), /A letter was not written.*Write it again/);
  key('Escape');
  await quiet();
});

test('Backspace can empty the replacement before the answer', async () => {
  const { yes } = add('paragraph');
  type('a');
  key('Backspace');
  key('Backspace');
  await yes();
  deepEqual([at().value, at().selectionStart], ['', 0]);
  key('Escape');
  await quiet();
});

test('a refusal names the kept letters even after a dead key', async () => {
  const { gate, note } = add('heading');
  type('caf');
  key('Dead');
  key('e');
  gate.reject(new Error('Offline'));
  await quiet();
  match(note(), /Not written: “caf”/);
  match(note(), /A letter was not written.*Write it again/);
});

test('Backspace after a composed accent takes the whole letter', async () => {
  const { yes, words } = add('heading');
  type('ca');
  at().dispatchEvent(new view.CompositionEvent('compositionstart'));
  at().dispatchEvent(new view.CompositionEvent('compositionend', { data: 'fe\u0301' }));
  key('Backspace');
  type('é');
  doc.body.appendChild(doc.createElement('input')).focus();
  await yes();
  equal(words(), 'café');
});

test('a 229 that starts a finished composition needs no warning', async () => {
  const { yes, words, note } = add('quote');
  type('a');
  ok(key('Process', { keyCode: 229 }));
  at().dispatchEvent(new view.CompositionEvent('compositionstart'));
  at().dispatchEvent(new view.CompositionEvent('compositionend', { data: '京' }));
  type('b');
  await yes();
  deepEqual([at().value, note().includes('not written')], ['a京b', false]);
  key('Escape');
  await quiet();
  equal(words(), 'a京b');
});
