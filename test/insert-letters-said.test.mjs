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

function add(kind = 'heading') {
  const editor = doc.createElement('bp-agility'), nav = doc.createElement('nav'), gate = Promise.withResolvers();
  doc.body.replaceChildren(nav, editor);
  editor.section = initialPage().sections[0];
  editor.focusBlock('p1');
  editor.accept = () => gate.promise;
  const palette = mount({ doc, editor, nav });
  palette.open();
  const button = palette.panel.querySelector(`[data-template-id=${kind}] [data-slot=button]`);
  button.focus();
  button.click();
  equal(doc.activeElement, palette.trigger);
  return { editor, said: () => editor.textContent,
    yes: async () => { gate.resolve({ rev: '1' }); await quiet(); },
    no: async () => { gate.reject({ status: 403, message: 'Refused' }); await quiet(); } };
}

for (const kind of ['heading', 'paragraph', 'quote']) test(`${kind}: told of at once, and beside a yes`, async () => {
  const { said, yes } = add(kind);
  type('Open');
  match(said(), /“Open” was not written: the new block isn’t there yet\./);
  await yes();
  match(said(), /Added .+ “Open” was not written\. Write it again\./);
  ok(doc.activeElement.matches('[data-slot=agility-text]'));
  type('x');
  doesNotMatch(said(), /“Openx”/);
});

test('letters after a press on blank page are told of too', async () => {
  const { said, yes } = add();
  type('Op');
  doc.activeElement.blur();
  type('en');
  await yes();
  match(said(), /Added .+ “Open” was not written\. Write it again\./);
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
