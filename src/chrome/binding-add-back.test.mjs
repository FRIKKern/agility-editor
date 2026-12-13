import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const GONE = 'This block is filled from “headline”, which the document no longer has.';
const ADD_BACK = 'Add field “headline” back';

test('Add field back makes the missing field again, fills the block, and undoes in one step', { skip }, async (t) => {
  const { click, evaluate } = await openChrome(t, ['button', 'segmented-control', 'toolbar', 'select', 'text-field']);
  await evaluate(`(async () => {
    await import('/src/element/bp-agility.js');
    const { mountBindingPanel } = await import('/src/chrome/binding-mount.js');
    const { createM1Page } = await import('/src/model/m1-page.js');
    await Promise.all(['ui-button', 'ui-select', 'ui-input', 'ui-field'].map((part) =>
      customElements.whenDefined(part)));
    window.el = document.createElement('bp-agility');
    const details = document.createElement('div');
    document.querySelector('main').append(el, details);
    const section = createM1Page();
    section.blocks[0].binding = { field: 'headline' };
    el.section = section;
    window.reported = [];
    // The panel knew the field before the saved draft came back without it.
    window.mount = mountBindingPanel(el, details, {
      fields: [{ name: 'headline', title: 'Main headline', type: 'text' }],
      onFields: (list) => reported.push(list.map(({ name, title, type }) => [name, title, type].join(':'))) });
    mount.load({ section: el.section, fields: [] });
    el.select(['h1']);
  })()`);
  const read = (expression) => evaluate(expression);
  const summary = () => read(`mount.host.querySelector('[data-slot="agility-current-binding"]').textContent`);
  const button = (name) => `ui-button[aria-label="${name}"] [data-slot="button"]`;
  const shown = () => read(`[...mount.host.querySelectorAll('[data-slot=agility-binding-actions] ui-button')]
    .filter((host) => !host.hidden).map((host) => host.getAttribute('aria-label'))`);

  assert.equal(await summary(), GONE);
  assert.deepEqual(await shown(), [ADD_BACK, 'Stop filling this block'], 'the two ways on: add it back, or unbind');
  assert.deepEqual(await read('mount.fields'), []);

  await click(button(ADD_BACK));
  // Its last title and type here, through the same create-and-bind as "Add field and fill this block".
  assert.deepEqual(await read('mount.fields'), [{ name: 'headline', title: 'Main headline', type: 'text' }]);
  assert.deepEqual(await read('reported.at(-1)'), ['headline:Main headline:text']);
  assert.equal(await summary(), 'Hero — filled from Main headline');
  // Document field offers it again, as for any bound block.
  assert.deepEqual(await shown(), ['Fill this block', 'Stop filling this block']);
  assert.equal(await read(`document.activeElement?.dataset.slot`), 'agility-current-binding',
    'focus leaves the button it hid for the line that names the field');
  assert.equal(await read(`el.querySelector('ui-button[aria-label="Undo"] [data-slot="button"]').title`),
    'Undo: add field “headline” back');

  // One Undo: the field is gone again and the panel says so. Redo brings it back.
  assert.equal(await read('el.undo()'), true);
  assert.deepEqual(await read('mount.fields'), []);
  assert.deepEqual(await read('reported.at(-1)'), []);
  assert.equal(await summary(), GONE);
  assert.deepEqual(await read('el.section.blocks[0].binding'), { field: 'headline' });
  assert.equal(await read('el.redo()'), true);
  assert.deepEqual(await read('mount.fields.map(({ name }) => name)'), ['headline']);
  assert.equal(await summary(), 'Hero — filled from Main headline');

  // Undone, then a new edit: Redo is gone, and so is the field.
  assert.equal(await read('el.undo()'), true);
  await click(button('Stop filling this block'));
  assert.equal(await read('el.redo()'), false);
  assert.deepEqual(await read('mount.fields'), []);

  // A field this page never saw comes back titled by its name, with the block's first field type.
  await read(`(() => {
    const section = el.section;
    section.blocks[1].binding = { field: 'lead' };
    el.section = section;
    mount.load({ section, fields: [] });
    el.select(['p1']);
  })()`);
  await click(button('Add field “lead” back'));
  assert.deepEqual(await read('mount.fields'), [{ name: 'lead', title: 'lead', type: 'string' }]);
});
