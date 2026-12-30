// An author chooses a text block in + Block and types before the app has answered. The letters aren't written, and the
// author is told of them.
import { doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from '../src/chrome/palette-mount.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
const type = (text, how) => [...text].forEach(key => doc.activeElement.dispatchEvent(
  new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how })));

function add({ rev = '', beside = false } = {}) {
  const editor = doc.createElement('bp-agility'), nav = doc.createElement('nav'), gate = Promise.withResolvers();
  if (!beside) doc.body.replaceChildren();
  doc.body.append(nav, editor);
  if (rev) editor.contract = '0.2';
  editor.section = initialPage().sections[0];
  editor.focusBlock('p1');
  if (rev) editor.rev = rev;
  editor.accept = () => gate.promise;
  const palette = mount({ doc, editor, nav });
  palette.open();
  const button = palette.panel.querySelector('[data-template-id=heading] [data-slot=button]');
  button.focus();
  button.click();
  equal(doc.activeElement, palette.trigger);
  return { editor, trigger: palette.trigger, said: () => editor.textContent,
    seen: () => editor.querySelector('[data-slot=agility-key-note]').textContent,
    yes: async () => { gate.resolve({ rev: '1' }); await quiet(); },
    no: async () => { gate.reject({ status: 403, message: 'Refused' }); await quiet(); } };
}

test('told of at once, and beside a yes', async () => {
  const { said, yes } = add();
  type('Open');
  match(said(), /“Open” was not written: the new block isn’t there yet\./);
  await yes();
  match(said(), /Added .+ “Open” was not written\. Write it again\./);
  ok(doc.activeElement.matches('[data-slot=agility-text]'));
  type('x');
  doesNotMatch(said(), /“Openx”/);
});

test('after a press on blank page they are told of too, and stay in sight beside the yes', async () => {
  const { seen, yes } = add();
  type('Op');
  doc.activeElement.blur();
  type('en');
  await yes();
  match(seen(), /Added .+ “Open” was not written\. Write it again\./);
});

test('told of beside a no', async () => {
  const { said, no } = add();
  type('Open');
  await no();
  match(said(), /Could not add .+ Refused “Open” was not written\. Write it again\./);
});

test('a command and Space on the button aren’t letters', async () => {
  const { said, yes } = add();
  type('k', { ctrlKey: true });
  type(['Dead'], { metaKey: true });
  type(' ');
  await yes();
  doesNotMatch(said(), /not written/);
});

test('nothing is told once a new page has dropped the step', async () => {
  const { editor, said } = add();
  editor.section = initialPage().sections[0];
  await quiet();
  type('Open');
  doesNotMatch(said(), /not written/);
});

test('a new revision drops the step: that is said, and nothing more is told of', async () => {
  const { editor, seen, trigger } = add({ rev: '1' });
  type('Open');
  editor.rev = '2';
  await quiet();
  equal(seen(), '“Open” was not written. Write it again.');
  trigger.focus();
  type('x');
  doesNotMatch(seen(), /“Openx”/);
});

test('of two editors that wait, one tells of letters typed on blank page', () => {
  const first = add(), last = add({ beside: true });
  doc.activeElement.blur();
  type('Open');
  equal(first.seen(), '');
  match(last.seen(), /“Open” was not written/);
});

test('with the newest editor out of the page, the other one names every letter typed on blank page', async () => {
  const first = add(), last = add({ beside: true });
  last.editor.remove();
  doc.activeElement.blur();
  type('Open');
  match(first.seen(), /“Open” was not written/);
});

test('a word goes on after the newest editor has its answer: the next one names all of it', async () => {
  const first = add(), last = add({ beside: true });
  doc.activeElement.blur();
  type('Op');
  await last.yes();
  type('en');
  await first.yes();
  match(first.seen(), /Added .+ “Open” was not written\. Write it again\./);
});

test('what the author has written again somewhere else isn’t named as lost by the next editor', async () => {
  const first = add(), last = add({ beside: true }), box = doc.body.appendChild(doc.createElement('input'));
  doc.activeElement.blur();
  type('Op');
  await last.yes();
  box.focus();
  type('Op');
  box.blur();
  type('x');
  match(first.seen(), /“x” was not written/);
});

test('an editor that is put back tells of letters again, also when a key was pressed while it was out', () => {
  const { editor, seen } = add();
  editor.remove();
  type('a');
  doc.body.append(editor);
  type('b');
  match(seen(), /“b” was not written/);
});

test('another docId drops the step: the bar stops saying that the block will come', async () => {
  const { editor, seen, yes } = add();
  type('Open');
  editor.docId = 'other';
  await yes();
  equal(seen(), '“Open” was not written. Write it again.');
});

test('locked before the yes, the new text doesn’t open: the letters are told of, and nothing when none were typed', async () => {
  for (const typed of ['Open', '']) {
    const { editor, said, seen, yes } = add();
    type(typed);
    editor.readOnly = true;
    await yes();
    if (typed) match(seen(), /Added .+ “Open” was not written\. Write it again\./);
    else doesNotMatch(said(), /Added|not written/);
  }
});
