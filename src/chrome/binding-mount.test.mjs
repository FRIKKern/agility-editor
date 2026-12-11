import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../model/m1-page.js';
import { compatibleTypes, fieldIssue, selectedBlock } from './binding-mount.js';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

test('field types follow the binding model for each block', () => {
  const types = Object.fromEntries(createM1Page().blocks.map((block) => [block.id, compatibleTypes(block)]));
  assert.deepEqual(types.h1, ['string', 'text']);
  assert.deepEqual(types.p1, ['string', 'text', 'portableDoc']);
  assert.deepEqual(types.img, ['image']);
  // The model sets no modes for an action block, so it takes any field type.
  assert.equal(types.a1.length, 7);
  assert.deepEqual(compatibleTypes({ type: 'heading', id: 'x', binding: { field: 'old', mode: 'rich' } }),
    ['string', 'text']);
});

test('the panel reads one selected block and its binding', () => {
  const section = createM1Page();
  section.blocks[1].binding = { field: 'summary' };
  assert.equal(selectedBlock({ section, selected: [] }), null);
  assert.equal(selectedBlock({ section, selected: ['h1', 'p1'] }), null);
  assert.equal(selectedBlock({ section: null, selected: ['h1'] }), null);
  assert.deepEqual(selectedBlock({ section, selected: ['h1'] }),
    { id: 'h1', label: 'Hero', binding: null, compatibleTypes: ['string', 'text'] });
  const selected = ['p1'];
  assert.equal(selectedBlock({ section, selected }).binding, 'summary');
  section.blocks[1].binding = { field: 'summary', mode: 'rich' };
  assert.deepEqual(selectedBlock({ section, selected }).compatibleTypes, ['portableDoc']);
});

test('a new field needs a free safe name, a title and a model type', () => {
  const fields = [{ name: 'title', title: 'Title', type: /** @type {const} */ ('string') }];
  const field = (over) => ({ name: 'lead', title: 'Lead', type: 'text', ...over });
  assert.equal(fieldIssue(fields, field({})), '');
  assert.equal(fieldIssue(fields, field({ name: 'a.b' })), '');
  for (const [over, issue] of [[{ name: 'title' }, 'field-exists'], [{ name: '1st' }, 'field-name'],
    [{ name: 'constructor' }, 'field-name'], [{ name: 'prototype' }, 'field-name'],
    [{ name: '__proto__' }, 'field-name'], [{ title: '  ' }, 'field-title'], [{ type: 'html' }, 'field-type']]) {
    assert.equal(fieldIssue(fields, field(over)), issue, JSON.stringify(over));
  }
});

test('mounted beside <bp-agility>, the panel binds through the editor history', { skip }, async (t) => {
  const { click, evaluate, send } = await openChrome(t,
    ['button', 'segmented-control', 'toolbar', 'select', 'text-field']);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await evaluate(`(async () => {
    await import('/src/element/bp-agility.js');
    const { mountBindingPanel } = await import('/src/chrome/binding-mount.js');
    const { createM1Page } = await import('/src/model/m1-page.js');
    await Promise.all(['ui-button', 'ui-select', 'ui-input', 'ui-field'].map((part) =>
      customElements.whenDefined(part)));
    const main = document.querySelector('main');
    window.el = document.createElement('bp-agility');
    const details = document.createElement('div');
    main.append(el, details);
    el.section = createM1Page();
    window.errors = [];
    el.addEventListener('bp-agility:error', (event) => errors.push(event.detail.code));
    window.reported = [];
    window.mount = mountBindingPanel(el, details, { fields: [{ name: 'title', title: 'Title', type: 'string' }],
      onFields: (list) => reported.push(list.map(({ name }) => name)) });
  })()`);
  const read = (expression) => evaluate(expression);
  const summary = () => read(`(() => {
    const line = mount.host.querySelector('[data-slot="agility-current-binding"]');
    return Array.from(line.children).filter((part) => part.getBoundingClientRect().width > 0)
      .map((part) => part.textContent).join('');
  })()`);
  const binding = (id) => read(`el.section.blocks.find((block) => block.id === ${JSON.stringify(id)}).binding ?? null`);
  const button = (name) => `ui-button[aria-label="${name}"] [data-slot="button"]`;
  const disabled = (name) =>
    read(`mount.host.querySelector(${JSON.stringify(button(name))}).hasAttribute('data-disabled')`);
  async function enterText(label, value) {
    await read(`mount.host.querySelector('input[aria-label="${label}"]').focus()`);
    await send('Input.insertText', { text: value });
  }

  const creationVisible = () => read(
    "mount.host.querySelector('[data-slot=agility-field-creation]').checkVisibility()");
  const panelHidden = () => read('mount.host.querySelector(\'[data-slot="agility-binding-panel"]\').hidden');
  // One named region, as the page's other panels: the heading names it and the inner panel adds no second name.
  assert.deepEqual(await read(`(() => {
    const heading = mount.host.querySelector('h2');
    const inner = mount.host.querySelector('[data-slot="agility-binding-panel"]');
    return [mount.host.localName, mount.host.className, mount.host.getAttribute('aria-labelledby') === heading.id,
      heading.id, heading.textContent, inner.hasAttribute('aria-label')];
  })()`), ['section', 'panel', true, 'field-binding-heading', 'Field binding', false]);
  assert.equal(await panelHidden(), true);
  await read(`el.select(['h1'])`);
  assert.equal(await summary(), 'Hero — not bound to a field');

  await enterText('Field name', 'headline');
  const title = 'A very long field title for the trail guide that keeps going beyond the space available';
  const short = 'A very long field title for the trail guide…';
  const undoTitle = () => read(`el.querySelector('ui-button[aria-label="Undo"] [data-slot="button"]').title`);
  await enterText('Field title', title);
  assert.equal(await disabled('Add field and fill this block'), false);
  await click(button('Add field and fill this block'));
  assert.deepEqual(await binding('h1'), { field: 'headline' });
  assert.equal(await creationVisible(), false);
  assert.equal(await summary(), `Hero ↔ ${short}`);
  assert.deepEqual(await read('mount.fields.map(({ name }) => name)'), ['title', 'headline']);
  assert.equal(await undoTitle(), `Undo: bind to ${short}`);

  assert.equal(await read('el.undo()'), true);
  assert.equal(await binding('h1'), null);
  assert.equal(await creationVisible(), true);
  assert.equal(await summary(), 'Hero — not bound to a field');
  assert.equal(await read('el.redo()'), true);
  assert.equal(await summary(), `Hero ↔ ${short}`);

  await click('[data-slot="select-trigger"][aria-label="Document field"]');
  await click('ui-select[aria-label="Document field"] ui-select-item[value="title"]');
  await click(button('Bind field'));
  assert.deepEqual(await binding('h1'), { field: 'title' });
  assert.equal(await undoTitle(), 'Undo: bind to Title');
  await click(button('Unbind field'));
  assert.equal(await binding('h1'), null);
  assert.equal(await read('el.undo()'), true);
  assert.equal(await summary(), 'Hero ↔ Title');
  assert.equal(await read('el.redoTitle()'), 'Redo Unbound from Title', 'the step names the field by its title');

  // Read-only disables binding and field creation during a save.
  await read(`el.select(['p1'])`);
  await enterText('Field name', 'lead');
  await enterText('Field title', 'Lead');
  assert.equal(await disabled('Add field and fill this block'), false);
  await read('el.readOnly = true; mount.sync()');
  for (const name of ['Bind field', 'Unbind field', 'Add field and fill this block']) assert.equal(await disabled(name), true);
  assert.equal(await read(`mount.host.querySelector('input[aria-label="Field name"]').disabled`), true);
  await read('el.readOnly = false; mount.sync()');
  assert.equal(await disabled('Add field and fill this block'), false);

  // An apply error rolls create-and-bind back: here an acceptor is set, which refuses the host-local verbs.
  await read(`el.accept = () => ({ rev: 'server-1' })`);
  await click(button('Add field and fill this block'));
  await read(`el.select(['h1'])`);
  await click(button('Unbind field'));
  assert.deepEqual(await read('errors'), ['unsupported-op', 'unsupported-op']);
  assert.deepEqual(await binding('h1'), { field: 'title' });
  assert.deepEqual(await read('mount.fields.map(({ name }) => name)'), ['title', 'headline'], 'no field is left over');
  assert.equal(await summary(), 'Hero ↔ Title');
  await read('el.accept = null');

  // A new section emits no event; the shell's onSaved(draft) resyncs the panel, with no read-only toggle.
  await read(`(() => {
    const section = el.section;
    section.blocks.find((block) => block.id === 'h1').binding = { field: 'headline' };
    el.section = section;
  })()`);
  assert.equal(await read('el.readOnly'), false);
  assert.equal(await panelHidden(), false, 'stale until the host syncs');
  await read(`mount.sync({ section: el.section, rev: '9' })`);
  assert.equal(await panelHidden(), true);
  await read(`el.select(['h1'])`);
  assert.equal(await summary(), `Hero ↔ ${short}`);

  await read(`el.select(['img'])`);
  assert.equal(await summary(), 'Figure — not bound to a field');
  const fieldSelect = 'ui-select[aria-label="Document field"]';
  assert.equal(await read(`mount.host.querySelector('${fieldSelect}').hasAttribute('disabled')`), true,
    'no image field exists yet');

  // Each change to the list reaches the host (to save with its draft): the create, then the refused create and its
  // rollback.
  assert.deepEqual(await read('reported'),
    [['title', 'headline'], ['title', 'headline', 'lead'], ['title', 'headline']]);
  // The shell hands each saved draft to load: its list replaces the panel's, and a bound field it lacks (a draft
  // saved before the list was) comes back, so the bound heading still shows and can pick its field.
  await read(`mount.load({ section: el.section, fields: [{ name: 'lead', title: 'Lead', type: 'text' }] })`);
  const recovered = [{ name: 'lead', title: 'Lead', type: 'text' },
    { name: 'headline', title: 'headline', type: 'string' }];
  assert.deepEqual(await read('mount.fields'), recovered);
  assert.deepEqual(await read('reported.at(-1)'), ['lead', 'headline']);
  await read(`el.select(['h1'])`);
  assert.equal(await summary(), 'Hero ↔ headline', 'a recovered field is titled by its name');
  assert.equal(await read(`mount.host.querySelector('${fieldSelect}').value`), 'headline');
  await read(`mount.load({ section: el.section })`);
  assert.deepEqual(await read('mount.fields.map(({ name }) => name)'), ['headline']);

  // The 500th field can be created. The 501st is disabled and explained, and existing fields stay available.
  await click(button('Unbind field'));
  await read(`mount.load({ fields: Array.from({ length: 499 }, (_, i) =>
    ({ name: 'field' + i, title: 'Field ' + i, type: 'string' })) })`);
  await enterText('Field name', 'last');
  await enterText('Field title', 'Last field');
  assert.equal(await disabled('Add field and fill this block'), false);
  await click(button('Add field and fill this block'));
  assert.equal(await read('mount.fields.length'), 500);
  assert.deepEqual(await binding('h1'), { field: 'last' });
  assert.equal(await creationVisible(), false);
  assert.equal(await disabled('Unbind field'), false);
  await read(`el.select(['p1'])`);
  assert.equal(await creationVisible(), true);
  assert.equal(await disabled('Add field and fill this block'), true);
  assert.equal(await read(`mount.host.querySelector('[data-slot="agility-field-creation"] p:not([hidden])')
    .textContent`), 'A draft can have at most 500 document fields.');
  assert.equal(await read(`mount.host.querySelector('${fieldSelect}').hasAttribute('disabled')`), false);

  await read('mount.load({ section: el.section, fields: mount.fields.slice(1) })');
  assert.equal(await read('mount.fields.length'), 499);
  assert.equal(await read(`mount.host.querySelector('[data-slot="agility-field-creation"] p:not([hidden])')`), null);
  await enterText('Field name', 'replacement');
  await enterText('Field title', 'Replacement field');
  assert.equal(await disabled('Add field and fill this block'), false);
});
