// Undo and Redo of a field's value change that field alone. What stands beside it under the same root stays, also what
// the app has put there since.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { fieldFlow } from '../chrome/field-flow.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
await import('./bp-agility.js');

const FIELDS = [{ name: 'seo.title', title: 'Title', type: /** @type {const} */ ('text') }];
function page(values) {
  document.body.replaceChildren();
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.append(editor);
  const section = createM1Page();
  section.blocks[1] = /** @type {any} */ ({ id: 'p1', type: 'paragraph', text: '',
    binding: { field: 'seo.title', mode: 'text' } });
  Object.assign(editor, { section, fields: FIELDS, values });
  return { editor, edit: value => fieldFlow(editor, FIELDS).edit('p1', value) };
}

const theirs = { description: 'From the app' };
for (const [name, start, app, undone, redone] of [
  ['the app changed another field under the same root', { seo: { title: 'A', description: 'About A' } },
    seo => ({ ...seo, ...theirs }), { seo: { title: 'A', ...theirs } }, { seo: { title: 'B', ...theirs } }],
  ['the app took another field away', { seo: { title: 'A', description: 'About A' } }, ({ title }) => ({ title }),
    { seo: { title: 'A' } }, { seo: { title: 'B' } }],
  ['the field had no value', { seo: { description: 'About A' } }, seo => ({ ...seo, ...theirs }), { seo: theirs },
    { seo: { title: 'B', ...theirs } }],
  ['there was nothing under the root, and the app put something there', {}, seo => ({ ...seo, ...theirs }),
    { seo: theirs }, { seo: { title: 'B', ...theirs } }],
  ['there was nothing under the root', { other: 1 }, seo => seo, { other: 1 }, { other: 1, seo: { title: 'B' } }],
  ['the root was null', { seo: null }, seo => seo, { seo: null }, { seo: { title: 'B' } }],
  ['the value was null', { seo: { title: null } }, seo => seo, { seo: { title: null } }, { seo: { title: 'B' } }],
  ['the app put plain words where the root was', { seo: { title: 'A' } }, () => 'Plain', { seo: 'Plain' },
    { seo: 'Plain' }],
]) {
  test(`Undo and Redo of a field when ${name}`, () => {
    const { editor, edit } = page(/** @type {any} */ (start));
    assert.equal(edit('B'), true);
    assert.equal(editor.values.seo.title, 'B');
    editor.values = { ...editor.values, seo: /** @type {any} */ (app)(editor.values.seo) };
    assert.equal(editor.undo(), true);
    assert.deepEqual(editor.values, undone);
    assert.equal(editor.redo(), true);
    assert.deepEqual(editor.values, redone);
  });
}

test('a step kept from an older editor holds the whole root, and is undone as it was made', () => {
  const { editor } = page({ seo: { title: 'A', description: 'About A' } });
  const root = title => ({ value: { title, description: 'About A' } });
  editor.apply({ op: 'field-value', id: 'p1', name: 'seo.title', before: root('A'), after: root('B') }, 'Edited');
  assert.deepEqual(editor.values.seo, root('B').value);
  editor.undo();
  assert.deepEqual(editor.values, { seo: { title: 'A', description: 'About A' } });
});
